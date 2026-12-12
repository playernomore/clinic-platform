import { PLANS } from "@/lib/plans";
import { TRIAL_GRACE_DAYS, trialInfo } from "@/lib/trial";
import type { BillingCycle, ClinicStatus, PlanTier } from "@/types/database";

/**
 * VELTY Care subscription rules (024), with no I/O so pages, the webhook and
 * the daily cron agree.
 *
 * Price: the package (monthly, or the annual rate x 12) plus the clinic's
 * monthly add-ons (x 12 for annual). The 20%-off-a-second-app discount is not
 * applied online yet: VELTY records those payments by hand.
 *
 * After paid_until: 7 days' grace (same as the trial), then the cron
 * suspends the clinic.
 */

export const SUBSCRIPTION_GRACE_DAYS = TRIAL_GRACE_DAYS;
/** Renewal reminder this many days before paid_until. */
export const RENEWAL_NOTICE_DAYS = 7;

const DAY_MS = 86_400_000;

export const CYCLES: { id: BillingCycle; label: string; months: number }[] = [
  { id: "monthly", label: "Monthly", months: 1 },
  { id: "annual", label: "Yearly (about 15% off the package)", months: 12 },
];

export function isBillingCycle(value: unknown): value is BillingCycle {
  return value === "monthly" || value === "annual";
}

export type LineItem = { label: string; amount_php: number };
export type AddonCharge = { name: string; monthly_php: number };

/** `price` comes from the Control Panel price list (lib/prices.ts); without it, the rate card in lib/plans.ts. */
export function subscriptionQuote(
  tier: PlanTier,
  cycle: BillingCycle,
  addons: AddonCharge[],
  price?: { monthly: number; annual: number },
): { items: LineItem[]; total: number } {
  const plan = PLANS[tier];
  const months = cycle === "annual" ? 12 : 1;
  const packageMonthly = cycle === "annual" ? (price?.annual ?? plan.annualPricePhp) : (price?.monthly ?? plan.launchPricePhp);
  const items: LineItem[] = [
    {
      label: `VELTY Care ${plan.name} plan, ${cycle === "annual" ? "12 months" : "1 month"}`,
      amount_php: packageMonthly * months,
    },
    ...addons
      .filter((a) => a.monthly_php > 0)
      .map((a) => ({ label: `${a.name}, ${months === 12 ? "12 months" : "1 month"}`, amount_php: Math.round(a.monthly_php * months * 100) / 100 })),
  ];
  const total = Math.round(items.reduce((sum, item) => sum + item.amount_php, 0) * 100) / 100;
  return { items, total };
}

export type SubscriptionState =
  | { state: "trial"; endsAt: Date; daysLeft: number }
  | { state: "trial_grace"; endsAt: Date; locksAt: Date; daysLeft: number }
  | { state: "trial_locked"; endsAt: Date }
  | { state: "active"; paidUntil: Date; daysLeft: number; renewSoon: boolean }
  | { state: "overdue"; paidUntil: Date; suspendsAt: Date; daysLeft: number }
  | { state: "active_manual" }
  | { state: "suspended"; paidUntil: Date | null };

type Fields = { status: ClinicStatus; trial_ends_at: string | null; paid_until: string | null };

export function subscriptionState(clinic: Fields, now: Date): SubscriptionState {
  const paidUntil = clinic.paid_until ? new Date(clinic.paid_until) : null;
  if (clinic.status === "suspended") return { state: "suspended", paidUntil };
  const trial = trialInfo(clinic, now);
  if (trial.state === "running") return { state: "trial", endsAt: trial.endsAt, daysLeft: trial.daysLeft };
  if (trial.state === "grace") return { state: "trial_grace", endsAt: trial.endsAt, locksAt: trial.locksAt, daysLeft: trial.daysLeft };
  if (trial.state === "ended") return { state: "trial_locked", endsAt: trial.endsAt };
  if (!paidUntil || Number.isNaN(paidUntil.getTime())) return { state: "active_manual" };
  const left = paidUntil.getTime() - now.getTime();
  if (left > 0) {
    const daysLeft = Math.ceil(left / DAY_MS);
    return { state: "active", paidUntil, daysLeft, renewSoon: daysLeft <= RENEWAL_NOTICE_DAYS };
  }
  const suspendsAt = new Date(paidUntil.getTime() + SUBSCRIPTION_GRACE_DAYS * DAY_MS);
  return { state: "overdue", paidUntil, suspendsAt, daysLeft: Math.max(0, Math.ceil((suspendsAt.getTime() - now.getTime()) / DAY_MS)) };
}

/** A Manila calendar date (YYYY-MM-DD), used as the "once per period" key of lifecycle emails. */
export function manilaDateKey(date: Date): string {
  return date.toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
}

/**
 * Trial reminder emails: day 7, day 12 and the last day of the 14-day trial.
 * Counted in Manila calendar days, with the sign-up day as day 1, so the end
 * date is day 15: day 7 = 8 days left, day 12 = 3, the last day = 1 (or 0
 * when the trial ends later today). Only the latest reminder that is due is
 * sent, each once per trial end date, so a missed run never sends two at once
 * and an extended trial gets its reminders again.
 */
export type TrialReminderStage = "day7" | "day12" | "last";

export const TRIAL_REMINDER_DAYS_LEFT: Record<TrialReminderStage, number> = { day7: 8, day12: 3, last: 1 };

/** Whole Manila calendar days from today to the date of `date` (0 = today). */
export function manilaDaysUntil(date: Date, now: Date): number {
  return Math.round((Date.parse(manilaDateKey(date)) - Date.parse(manilaDateKey(now))) / DAY_MS);
}

export function trialReminderDue(endsAt: Date, now: Date): { stage: TrialReminderStage; daysLeft: number } | null {
  if (!(endsAt.getTime() > now.getTime())) return null;
  const daysLeft = Math.max(0, manilaDaysUntil(endsAt, now));
  if (daysLeft <= TRIAL_REMINDER_DAYS_LEFT.last) return { stage: "last", daysLeft };
  if (daysLeft <= TRIAL_REMINDER_DAYS_LEFT.day12) return { stage: "day12", daysLeft };
  if (daysLeft <= TRIAL_REMINDER_DAYS_LEFT.day7) return { stage: "day7", daysLeft };
  return null;
}

export function formatPhp(amount: number): string {
  return `₱${amount.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatManilaDay(date: Date | string): string {
  return new Date(date).toLocaleDateString("en-PH", { month: "long", day: "numeric", year: "numeric", timeZone: "Asia/Manila" });
}

export const METHOD_LABELS: Record<string, string> = {
  gcash: "GCash",
  paymaya: "Maya",
  card: "Credit/debit card",
  qrph: "QR Ph",
  dob: "Online banking",
  grab_pay: "GrabPay",
  billease: "BillEase",
  bank_transfer: "Bank transfer",
  cash: "Cash",
  otc: "Over the counter",
  other: "Other",
};

export function methodLabel(method: string | null): string {
  if (!method) return "Online payment";
  return METHOD_LABELS[method] ?? method;
}

/** Methods VELTY staff can record by hand in the Control Panel. */
export const MANUAL_METHODS = ["gcash", "paymaya", "bank_transfer", "cash", "otc", "card", "other"] as const;

/** 030: how an owner can say they paid when uploading a proof. */
export const PROOF_METHODS = ["gcash", "paymaya", "bank_transfer", "other"] as const;
export type ProofMethod = (typeof PROOF_METHODS)[number];

export function isProofMethod(value: unknown): value is ProofMethod {
  return typeof value === "string" && (PROOF_METHODS as readonly string[]).includes(value);
}

/** 030: proof screenshots are PNG or JPG, up to 5 MB (matches the bucket limit). */
export const PROOF_MAX_BYTES = 5 * 1024 * 1024;
