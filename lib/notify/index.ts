import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import {
  bookingEmailHtml,
  bookingEmailSubject,
  bookingEmailText,
  bookingSms,
  type BookingMessageInput,
} from "./booking-message";
import { refundSmsCredits, spendSmsCredits } from "./credits";
import { emailConfigured, sendEmail } from "./email";
import { sendSms, smsConfigured, type SendResult } from "./sms";

export type ConfirmationPlan = {
  /** What the patient sees on the success screen. */
  sms: "queued" | "preview" | "off";
  email: "queued" | "preview" | "off";
  smsText: string;
  emailSubject: string;
};

export type ConfirmationJob = {
  clinicId: string;
  reference: string;
  mobile: string;
  email: string | null;
  replyTo: string | null;
  message: BookingMessageInput;
};

/**
 * Decides what will be sent for a booking. Email (free) goes to every patient
 * who enters one; SMS only for clinics with prepaid SMS credits (019). Real sends happen
 * only for bookings that were actually saved (never in demo mode) and only
 * when provider keys are set; otherwise the success screen shows a preview.
 */
export function planConfirmations(job: ConfirmationJob, demo: boolean, hasSmsCredits: boolean): ConfirmationPlan {
  return {
    sms: !hasSmsCredits ? "off" : !demo && smsConfigured() ? "queued" : "preview",
    email: !job.email ? "off" : !demo && emailConfigured() ? "queued" : "preview",
    smsText: bookingSms(job.message),
    emailSubject: bookingEmailSubject(job.message),
  };
}

export function serviceRoleAvailable(): boolean {
  return !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.SUPABASE_SERVICE_ROLE_KEY;
}

export async function recordNotification(
  job: { clinicId: string; reference: string },
  kind: "confirmation" | "reminder",
  channel: "sms" | "email",
  provider: string,
  result: SendResult,
) {
  if (!serviceRoleAvailable()) return;
  try {
    const { error } = await createAdminClient().rpc("record_booking_notification", {
      p_kind: kind,
      p_clinic_id: job.clinicId,
      p_booking_ref: job.reference,
      p_channel: channel,
      p_status: result.status,
      p_provider: provider,
      p_provider_message_id: result.status === "sent" ? result.providerMessageId : null,
      p_error_code: result.status === "failed" ? result.errorCode : null,
    });
    if (error) console.error("record_booking_notification failed:", error.message);
  } catch {
    console.error("record_booking_notification failed: client error");
  }
}

/**
 * Keeps the email the patient consented to on the appointment, so the
 * day-before reminder can reach it. Only when email sending is set up.
 */
async function storeReminderEmail(job: ConfirmationJob) {
  if (!job.email || !emailConfigured() || !serviceRoleAvailable()) return;
  const { error } = await createAdminClient().rpc("set_booking_email", {
    p_clinic_id: job.clinicId,
    p_booking_ref: job.reference,
    p_email: job.email,
  });
  if (error) console.error("set_booking_email failed:", error.message);
}

/** Sends whatever planConfirmations() queued. Run it inside after(). Never logs PII. */
export async function sendConfirmations(job: ConfirmationJob, plan: ConfirmationPlan): Promise<void> {
  const tasks: Promise<void>[] = [];
  if (plan.email === "queued") tasks.push(storeReminderEmail(job).catch(() => console.error("set_booking_email failed")));
  if (plan.sms === "queued") {
    tasks.push(
      (async () => {
        // Credits first: no credit, no SMS (the email still goes).
        if (!(await spendSmsCredits(job, "confirmation", plan.smsText))) return;
        const result = await sendSms(job.mobile, plan.smsText);
        if (result.status === "failed") {
          console.error("booking sms failed:", result.errorCode);
          await refundSmsCredits(job, "confirmation");
        }
        await recordNotification(job, "confirmation", "sms", "semaphore", result);
      })(),
    );
  }
  if (plan.email === "queued" && job.email) {
    tasks.push(
      sendEmail({
        to: job.email,
        subject: bookingEmailSubject(job.message),
        html: bookingEmailHtml(job.message),
        text: bookingEmailText(job.message),
        replyTo: job.replyTo,
      }).then(async (result) => {
        if (result.status === "failed") console.error("booking email failed:", result.errorCode);
        await recordNotification(job, "confirmation", "email", "resend", result);
      }),
    );
  }
  await Promise.allSettled(tasks);
}
