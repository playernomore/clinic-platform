import "server-only";

import { issueReminderCode } from "@/lib/booking/manage";
import { manageUrl } from "@/lib/booking/manage-rules";
import { formatSlot, manilaNow, manilaTimeOf } from "@/lib/booking/slots";
import { demoClinicById } from "@/lib/demo/clinic-registry";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { parseThemeConfig } from "@/lib/theme";
import type { DueReminderRow } from "@/types/database";
import {
  bookingEmailHtml,
  bookingEmailSubject,
  bookingEmailText,
  bookingSms,
  type BookingMessageInput,
} from "./booking-message";
import { refundSmsCredits, spendSmsCredits } from "./credits";
import { emailConfigured, sendEmail } from "./email";
import { recordNotification, serviceRoleAvailable } from "./index";
import { sendSms, smsConfigured } from "./sms";

/**
 * Day-before reminders. A daily cron (6 PM Manila) claims tomorrow's
 * still-scheduled online bookings (claim_due_reminders marks them, so a visit
 * never gets two) and sends email (free, when the patient gave one) and SMS
 * (clinics with prepaid SMS credits; one credit is spent per SMS before it
 * goes out and given back if the provider rejects it).
 */

/** Tomorrow's date in Manila, YYYY-MM-DD. */
export function manilaTomorrow(now: Date): string {
  return manilaNow(new Date(now.getTime() + 24 * 60 * 60_000)).date;
}

function dateLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-PH", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function reminderMessage(row: {
  clinic_name: string;
  theme_config: DueReminderRow["theme_config"];
  booking_ref: string;
  scheduled_at: string;
  branch_name: string | null;
  requested_doctor: string | null;
}): BookingMessageInput {
  const theme = parseThemeConfig(row.theme_config);
  const branch = theme.branches.find((item) => item.name === row.branch_name) ?? null;
  return {
    clinicName: row.clinic_name,
    reference: row.booking_ref,
    dateLabel: dateLabel(manilaNow(new Date(row.scheduled_at)).date),
    timeLabel: formatSlot(manilaTimeOf(row.scheduled_at)),
    branch: theme.branches.length > 1 ? row.branch_name : null,
    doctor: row.requested_doctor,
    clinicPhone: branch?.phone ?? theme.phone,
    language: theme.smsLanguage,
  };
}

export type ReminderRunResult = {
  day: string;
  claimed: number;
  sms: { sent: number; failed: number; noCredits: number };
  email: { sent: number; failed: number };
  skipped?: string;
};

export async function runDueReminders(now: Date, limit = 500): Promise<ReminderRunResult> {
  const day = manilaTomorrow(now);
  const result: ReminderRunResult = { day, claimed: 0, sms: { sent: 0, failed: 0, noCredits: 0 }, email: { sent: 0, failed: 0 } };
  if (!serviceRoleAvailable()) return { ...result, skipped: "supabase_not_configured" };
  if (!smsConfigured() && !emailConfigured()) return { ...result, skipped: "no_provider_configured" };

  const { data, error } = await createAdminClient().rpc("claim_due_reminders", { p_day: day, p_limit: limit });
  if (error) throw new Error(`claim_due_reminders failed: ${error.message}`);
  const rows = data ?? [];
  result.claimed = rows.length;

  // Clinic addresses for the cancel/reschedule link (012), one lookup per run.
  const clinicIds = [...new Set(rows.map((row) => row.clinic_id))];
  const hosts = new Map<string, { slug: string; custom_domain: string | null }>();
  if (clinicIds.length) {
    const { data: clinics } = await createAdminClient().from("clinics").select("id, slug, custom_domain").in("id", clinicIds);
    for (const clinic of clinics ?? []) hosts.set(clinic.id, clinic);
  }

  for (const row of rows) {
    // sms_addon_enabled is "has SMS credits" since 019.
    const message = reminderMessage(row);
    const willSend = (row.sms_addon_enabled && smsConfigured() && !!row.mobile_number) || (!!row.reminder_email && emailConfigured());
    const host = hosts.get(row.clinic_id);
    if (willSend && host && parseThemeConfig(row.theme_config).patientChanges) {
      const code = await issueReminderCode(row.appointment_id).catch(() => null);
      if (code) message.manageUrl = manageUrl(host, code);
    }
    const job = { clinicId: row.clinic_id, reference: row.booking_ref };
    const sends: Promise<void>[] = [];
    if (row.sms_addon_enabled && smsConfigured() && row.mobile_number) {
      const mobile = row.mobile_number;
      const text = bookingSms(message, "reminder");
      sends.push(
        (async () => {
          if (!(await spendSmsCredits(job, "reminder", text))) {
            result.sms.noCredits++;
            return;
          }
          const sent = await sendSms(mobile, text);
          result.sms[sent.status === "sent" ? "sent" : "failed"]++;
          if (sent.status === "failed") await refundSmsCredits(job, "reminder");
          await recordNotification(job, "reminder", "sms", "semaphore", sent);
        })(),
      );
    }
    if (row.reminder_email && emailConfigured()) {
      sends.push(
        sendEmail({
          to: row.reminder_email,
          subject: bookingEmailSubject(message, "reminder"),
          html: bookingEmailHtml(message, "reminder"),
          text: bookingEmailText(message, "reminder"),
          replyTo: parseThemeConfig(row.theme_config).email,
        }).then(async (sent) => {
          result.email[sent.status === "sent" ? "sent" : "failed"]++;
          await recordNotification(job, "reminder", "email", "resend", sent);
        }),
      );
    }
    await Promise.allSettled(sends);
  }
  return result;
}

export type ReminderPreview = {
  day: string;
  /** null in demo mode, where no bookings are stored. */
  due: number | null;
  smsCredits: number;
  sampleSms: string | null;
  sampleEmailSubject: string;
  live: { sms: boolean; email: boolean };
};

/** What tomorrow's run would send for one clinic, without claiming or sending. */
export async function previewReminders(clinicId: string, now: Date): Promise<ReminderPreview | null> {
  const day = manilaTomorrow(now);
  let clinic: { name: string; theme_config: DueReminderRow["theme_config"]; sms_credits_balance: number } | null;
  let due: number | null = null;
  let sample: DueReminderRow | null = null;

  if (!isSupabaseConfigured()) {
    clinic = demoClinicById(clinicId);
  } else {
    const db = createAdminClient();
    const [{ data: row }, { data: rows }] = await Promise.all([
      db.from("clinics").select("name, theme_config, sms_credits_balance").eq("id", clinicId).maybeSingle(),
      db.rpc("due_reminder_rows", { p_day: day, p_clinic_id: clinicId }),
    ]);
    clinic = row;
    due = rows?.length ?? 0;
    sample = rows?.[0] ?? null;
  }
  if (!clinic) return null;

  const theme = parseThemeConfig(clinic.theme_config);
  const firstBranch = theme.branches[0]?.name ?? null;
  const message = reminderMessage(
    sample ?? {
      clinic_name: clinic.name,
      theme_config: clinic.theme_config,
      booking_ref: "BK-SAMPLE",
      scheduled_at: `${day}T01:00:00.000Z`, // 9:00 AM Manila
      branch_name: firstBranch,
      requested_doctor: null,
    },
  );
  return {
    day,
    due,
    smsCredits: clinic.sms_credits_balance,
    sampleSms: clinic.sms_credits_balance > 0 ? bookingSms(message, "reminder") : null,
    sampleEmailSubject: bookingEmailSubject(message, "reminder"),
    live: { sms: smsConfigured() && clinic.sms_credits_balance > 0, email: emailConfigured() },
  };
}
