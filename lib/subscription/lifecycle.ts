import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import type { ClinicRow } from "@/types/database";
import { appUrl, onlinePaymentsReady, sendBillingEmail } from "./data";
import { paymentOverdueEmail, renewalDueEmail, suspendedEmail, trialEndedEmail, trialEndingEmail } from "./emails";
import { manilaDateKey, subscriptionState, trialReminderDue } from "./rules";

/**
 * The daily billing run (024), 9 AM Manila (worker.ts / wrangler.jsonc):
 *   1. suspends clinics whose paid period ended more than 7 days ago;
 *   2. emails owners once per period: trial reminders (day 7, day 12 and the
 *      last day), trial ended (grace starts), trial locked (grace ended),
 *      renewal due (last 7 days), payment overdue (grace), and paused
 *      (suspended by step 1).
 * A clinic that pays leaves the trial states, so its reminders stop.
 * Emails are deduplicated by billing_email_log, so running twice is safe.
 */

type Row = Pick<ClinicRow, "id" | "name" | "plan_tier" | "status" | "trial_ends_at" | "paid_until" | "billing_cycle">;

/** Only trials that ended in the last 30 days get the "paused" email (not years-old sign-ups). */
function recent(date: Date, now: Date): boolean {
  return now.getTime() - date.getTime() < 30 * 86_400_000;
}

export type LifecycleResult = { suspended: number; emailed: number; checked: number };

export async function runBillingLifecycle(now: Date): Promise<LifecycleResult> {
  const db = createAdminClient();
  const url = appUrl();
  const online = onlinePaymentsReady();
  let emailed = 0;

  const { data: suspendedIds, error } = await db.rpc("suspend_lapsed_subscriptions", { p_now: now.toISOString() });
  if (error) console.error("suspend_lapsed_subscriptions failed:", error.code);
  const lapsed = new Set((suspendedIds ?? []) as string[]);

  const { data } = await db
    .from("clinics")
    .select("id, name, plan_tier, status, trial_ends_at, paid_until, billing_cycle")
    .or("status.eq.trial,paid_until.not.is.null")
    .limit(2000);
  const clinics = (data ?? []) as Row[];

  for (const clinic of clinics) {
    const s = subscriptionState(clinic, now);
    let sent = false;
    if (lapsed.has(clinic.id) && clinic.paid_until) {
      sent = await sendBillingEmail(clinic.id, "suspended", `lapsed:${manilaDateKey(new Date(clinic.paid_until))}`, suspendedEmail(clinic, "lapsed", url));
    } else if (s.state === "trial") {
      const due = trialReminderDue(s.endsAt, now);
      if (due) {
        const key = `${manilaDateKey(s.endsAt)}:${due.stage}`;
        sent = await sendBillingEmail(clinic.id, "trial_ending", key, trialEndingEmail(clinic, due.stage, due.daysLeft, s.endsAt, url, online));
      }
    } else if (s.state === "trial_grace") {
      sent = await sendBillingEmail(clinic.id, "trial_ended", manilaDateKey(s.endsAt), trialEndedEmail(clinic, s.locksAt, url));
    } else if (s.state === "trial_locked" && recent(s.endsAt, now)) {
      sent = await sendBillingEmail(clinic.id, "suspended", `trial:${manilaDateKey(s.endsAt)}`, suspendedEmail(clinic, "trial", url));
    } else if (s.state === "active" && s.renewSoon) {
      sent = await sendBillingEmail(clinic.id, "renewal_due", manilaDateKey(s.paidUntil), renewalDueEmail(clinic, s.paidUntil, clinic.billing_cycle, url));
    } else if (s.state === "overdue") {
      sent = await sendBillingEmail(clinic.id, "payment_overdue", manilaDateKey(s.paidUntil), paymentOverdueEmail(clinic, s.paidUntil, s.suspendsAt, url));
    }
    if (sent) emailed += 1;
  }
  return { suspended: lapsed.size, emailed, checked: clinics.length };
}
