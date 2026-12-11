import "server-only";

import { sendEmail } from "@/lib/notify/email";
import { renderEmail, type EmailContent } from "@/lib/subscription/email-template";
import { billingEmailConfigured } from "@/lib/subscription/data";
import { manilaDateKey, trialReminderDue } from "@/lib/subscription/rules";
import { TRIAL_GRACE_DAYS } from "@/lib/trial";
import { createErpAdminClient, isErpConnected } from "./client";
import { ERP_APP_URL, ERP_PLANS, isErpPlan, type ErpBusiness } from "./data";
import { erpPausedEmail, erpTrialEndedEmail, erpTrialReminderEmail } from "./trial-emails";

/**
 * Business Management App trial emails, from VELTY Care's daily billing run
 * (9 AM Manila): day 7, day 12 and the last day of the trial, grace starts and
 * grace ends (read-only). Same rule as Clinic and Photo Studio.
 *
 * The ERP database decides where each business stands (company_access in
 * velty-ims 0101). Each email is written to that business's company_events
 * (action "email", detail.key), which is also how it is sent only once, and
 * VELTY staff see it in the business's history in the Control Panel. A business
 * that pays (or that VELTY keeps on for free) is "active", so its emails stop.
 * Jefferson's own legacy business never gets any.
 */

const DAY_MS = 86_400_000;
const SUBSCRIBE_URL = `${ERP_APP_URL}/#/settings/subscription`;
const SENDER = "billing-cron";

export type ErpReminderResult = { checked: number; emailed: number } | { skipped: string };

type Due = { business: ErpBusiness; key: string; content: EmailContent };

/** Pure: which email (if any) a business is due now. Exported for checks. */
export function erpEmailDue(b: ErpBusiness, now: Date): { key: string; content: EmailContent } | null {
  if (b.legacy || !b.trialEndsAt || b.paidUntil) return null;
  const endsAt = new Date(b.trialEndsAt);
  if (Number.isNaN(endsAt.getTime())) return null;
  const who = { name: b.name, planName: isErpPlan(b.plan) ? ERP_PLANS[b.plan].name : "Starter" };
  const end = manilaDateKey(endsAt);
  if (b.access === "trial") {
    const due = trialReminderDue(endsAt, now);
    if (!due) return null;
    return { key: `trial_${due.stage}:${end}`, content: erpTrialReminderEmail(who, due.stage, due.daysLeft, endsAt, SUBSCRIBE_URL) };
  }
  const locksAt = new Date(endsAt.getTime() + TRIAL_GRACE_DAYS * DAY_MS);
  if (b.access === "grace" && b.status === "trial") {
    return { key: `trial_ended:${end}`, content: erpTrialEndedEmail(who, locksAt, SUBSCRIBE_URL) };
  }
  // Read-only because the grace ran out (not suspended by VELTY staff), in the last 30 days only.
  if (b.access === "suspended" && b.status === "trial" && now.getTime() - locksAt.getTime() < 30 * DAY_MS) {
    return { key: `trial_locked:${end}`, content: erpPausedEmail(who, SUBSCRIBE_URL) };
  }
  return null;
}

function ownerEmails(b: ErpBusiness): string[] {
  return [...new Set((b.ownerEmail ?? "").split(",").map((e) => e.trim().toLowerCase()).filter((e) => e.includes("@")))].slice(0, 5);
}

export async function runErpTrialReminders(now: Date): Promise<ErpReminderResult> {
  if (!isErpConnected()) return { skipped: "erp_not_connected" };
  if (!billingEmailConfigured()) return { skipped: "email_not_configured" };
  const db = createErpAdminClient();
  const { data, error } = await db.rpc("admin_list_businesses");
  if (error) throw new Error(`admin_list_businesses: ${error.code ?? error.message}`);
  const businesses = (data ?? []) as ErpBusiness[];

  const due: Due[] = [];
  for (const business of businesses) {
    const email = erpEmailDue(business, now);
    if (email && ownerEmails(business).length) due.push({ business, ...email });
  }
  if (!due.length) return { checked: businesses.length, emailed: 0 };

  const { data: logged, error: logError } = await db
    .from("company_events")
    .select("company_id, detail")
    .eq("action", "email")
    .in("company_id", due.map((d) => d.business.id));
  if (logError) throw new Error(`company_events: ${logError.code ?? logError.message}`);
  const sentKeys = new Set((logged ?? []).map((row) => `${row.company_id}|${(row.detail as { key?: string } | null)?.key ?? ""}`));

  const from = process.env.BILLING_EMAIL_FROM || process.env.BOOKING_EMAIL_FROM;
  let emailed = 0;
  for (const { business, key, content } of due) {
    if (sentKeys.has(`${business.id}|${key}`)) continue;
    const { subject, html, text } = renderEmail(content);
    const to = ownerEmails(business);
    let ok = true;
    for (const recipient of to) {
      const result = await sendEmail({ to: recipient, subject, html, text, replyTo: process.env.BILLING_REPLY_TO ?? null, from });
      if (result.status !== "sent") ok = false;
    }
    // A failed send is not logged, so the next daily run tries again while it still applies.
    if (!ok) {
      console.error("business trial email failed:", key.split(":")[0]);
      continue;
    }
    const { error: insertError } = await db
      .from("company_events")
      .insert({ company_id: business.id, by_email: SENDER, action: "email", detail: { key, subject, to: to.length } });
    if (insertError) console.error("company_events insert failed:", insertError.code);
    emailed += 1;
  }
  return { checked: businesses.length, emailed };
}
