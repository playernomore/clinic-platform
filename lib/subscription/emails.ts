import { PLANS } from "@/lib/plans";
import type { BillingCycle, PlanTier } from "@/types/database";
import { LETTERHEAD, type EmailContent } from "./email-template";
import { formatManilaDay, formatPhp, methodLabel, type LineItem, type TrialReminderStage } from "./rules";

/**
 * The words of each billing email (024). Pure: lib/subscription/notify.ts
 * sends them; email-template.ts decides how they look.
 */

type Clinic = { name: string; plan_tier: PlanTier };

function packageName(tier: PlanTier): string {
  return `Package ${tier} (${PLANS[tier].name})`;
}

export function welcomeEmail(clinic: Clinic, trialEndsAt: Date, appUrl: string): EmailContent {
  return {
    subject: `Welcome to VELTY Care, ${clinic.name}`,
    heading: "Your 14-day free trial has started",
    blocks: [
      { kind: "p", text: `Thank you for trying VELTY Care for ${clinic.name}. You are on a free trial of ${packageName(clinic.plan_tier)} until ${formatManilaDay(trialEndsAt)}.` },
      { kind: "p", text: "Good first steps: add your doctors and staff, set your clinic hours, and share your booking link with patients." },
      { kind: "button", label: "Open VELTY Care", href: `${appUrl}/app` },
      { kind: "p", text: "The owner and staff guides walk you through every screen. Reply to this email if you need a hand. A real person answers." },
      { kind: "note", text: "No payment is needed during the trial. You can subscribe at any time from Subscription in the app; your paid month starts when the trial ends." },
    ],
  };
}

/** How to pay, in one line: online checkout once PayMongo is on, otherwise VELTY records the payment by hand. */
export function howToPay(online: boolean): string {
  return online
    ? "Pay in a minute by GCash, Maya, card, QR Ph or online banking."
    : "Open Subscription to see your price, then email billing@veltysolutions.com and we send GCash and bank transfer details. Your plan switches on as soon as we record your payment.";
}

function daysText(days: number): string {
  return `${days} day${days === 1 ? "" : "s"}`;
}

/** Day 7, day 12 and last-day trial reminders (lifecycle.ts, trialReminderDue). */
export function trialEndingEmail(
  clinic: Clinic,
  stage: TrialReminderStage,
  daysLeft: number,
  endsAt: Date,
  appUrl: string,
  online: boolean,
): EmailContent {
  const end = formatManilaDay(endsAt);
  const button = { kind: "button" as const, label: "Subscribe now", href: `${appUrl}/app/subscription` };
  const note = { kind: "note" as const, text: "Paying early never costs you trial days: your paid period starts when the trial ends." };
  if (stage === "day7") {
    return {
      subject: `${daysText(daysLeft)} left on your VELTY Care free trial`,
      heading: "How is your first week going?",
      blocks: [
        { kind: "p", text: `${clinic.name} is one week into the free trial of ${packageName(clinic.plan_tier)}. You have ${daysText(daysLeft)} left, until ${end}.` },
        { kind: "p", text: "To get the most from the rest of it: share your booking link with patients, turn on appointment reminders, and have your staff run the queue from their own logins." },
        { kind: "p", text: `Ready to keep it? ${howToPay(online)}` },
        button,
        note,
      ],
    };
  }
  if (stage === "day12") {
    return {
      subject: `Your VELTY Care free trial ends in ${daysText(daysLeft)}`,
      heading: `${daysText(daysLeft)} left on your free trial`,
      blocks: [
        { kind: "p", text: `${clinic.name}'s free trial of ${packageName(clinic.plan_tier)} ends on ${end}.` },
        { kind: "p", text: "Subscribe now to keep your website, online booking and patient records running without a break." },
        { kind: "p", text: howToPay(online) },
        button,
        note,
      ],
    };
  }
  const when = daysLeft <= 0 ? "today" : "tomorrow";
  return {
    subject: daysLeft <= 0 ? "Your VELTY Care free trial ends today" : "Last day of your VELTY Care free trial",
    heading: daysLeft <= 0 ? "Your free trial ends today" : "Last day of your free trial",
    blocks: [
      { kind: "p", text: `${clinic.name}'s free trial ends ${when}, ${end}.` },
      { kind: "p", text: "After that you get 7 days of grace, then your website and online booking turn off and new patients or records can't be added. Subscribe today and nothing changes for your clinic or your patients." },
      { kind: "p", text: howToPay(online) },
      button,
    ],
  };
}

export function trialEndedEmail(clinic: Clinic, locksAt: Date, appUrl: string): EmailContent {
  return {
    subject: "Your VELTY Care free trial has ended",
    heading: "Your free trial has ended",
    blocks: [
      { kind: "p", text: `${clinic.name}'s free trial has ended. Everything keeps working for 7 more days, until ${formatManilaDay(locksAt)}.` },
      { kind: "p", text: "After that your website and online booking turn off and new patients or records can't be added. You can still sign in, read charts and export patient data." },
      { kind: "button", label: "Subscribe now", href: `${appUrl}/app/subscription` },
    ],
  };
}

export function renewalDueEmail(clinic: Clinic, paidUntil: Date, cycle: BillingCycle | null, appUrl: string): EmailContent {
  return {
    subject: `Your VELTY Care subscription renews on ${formatManilaDay(paidUntil)}`,
    heading: "Time to renew your subscription",
    blocks: [
      { kind: "p", text: `${clinic.name}'s ${cycle === "annual" ? "yearly" : "monthly"} subscription is paid until ${formatManilaDay(paidUntil)}.` },
      { kind: "p", text: "Renew before then to keep everything running. The new period starts the day your current one ends, so paying early loses nothing." },
      { kind: "button", label: "Renew now", href: `${appUrl}/app/subscription` },
    ],
  };
}

export function paymentOverdueEmail(clinic: Clinic, paidUntil: Date, suspendsAt: Date, appUrl: string): EmailContent {
  return {
    subject: "Action needed: your VELTY Care payment is overdue",
    heading: "Your subscription payment is overdue",
    blocks: [
      { kind: "p", text: `${clinic.name}'s paid period ended on ${formatManilaDay(paidUntil)}. Everything still works during the 7-day grace period, until ${formatManilaDay(suspendsAt)}.` },
      { kind: "p", text: "If we don't receive payment by then, your website and online booking are paused. Your staff can still sign in, read charts and export patient data." },
      { kind: "button", label: "Pay now", href: `${appUrl}/app/subscription` },
    ],
  };
}

export function paymentFailedEmail(clinic: Clinic, amount: number, reason: string | null, appUrl: string): EmailContent {
  return {
    subject: "Your VELTY Care payment didn't go through",
    heading: "Your payment didn't go through",
    blocks: [
      { kind: "p", text: `We couldn't complete ${clinic.name}'s payment of ${formatPhp(amount)}.${reason ? ` The payment provider said: ${reason}.` : ""}` },
      { kind: "p", text: "Nothing was charged. Please try again, or use another method such as GCash, Maya or QR Ph." },
      { kind: "button", label: "Try again", href: `${appUrl}/app/subscription` },
      { kind: "note", text: "If money left your account but this email still arrived, reply with a screenshot and we'll sort it out." },
    ],
  };
}

export function suspendedEmail(clinic: Clinic, reason: "trial" | "lapsed", appUrl: string): EmailContent {
  return {
    subject: "Your VELTY Care website and booking are paused",
    heading: "Your account is paused",
    blocks: [
      {
        kind: "p",
        text:
          reason === "trial"
            ? `${clinic.name}'s free trial and 7-day grace period have ended, so your website and online booking are now off.`
            : `We didn't receive ${clinic.name}'s renewal within the 7-day grace period, so your website and online booking are now paused.`,
      },
      { kind: "p", text: "Your data is safe. Staff can still sign in, read charts and export patient records. Pay any time to switch everything back on right away." },
      { kind: "button", label: "Pay and reactivate", href: `${appUrl}/app/subscription` },
    ],
  };
}

export type ReceiptData = {
  receiptNumber: string;
  clinicName: string;
  billTo: string | null;
  paidAt: Date;
  method: string | null;
  reference: string | null;
  cycle: BillingCycle;
  periodStart: Date;
  periodEnd: Date;
  items: LineItem[];
  total: number;
};

export function receiptEmail(r: ReceiptData, appUrl: string, paymentId: string): EmailContent {
  return {
    subject: `Receipt ${r.receiptNumber}: VELTY Care payment received`,
    eyebrow: `${LETTERHEAD.receiptTitle} ${r.receiptNumber}`,
    heading: `Thank you, we received ${formatPhp(r.total)}`,
    blocks: [
      { kind: "p", text: `Payment for ${r.clinicName}'s VELTY Care subscription, ${formatManilaDay(r.periodStart)} to ${formatManilaDay(r.periodEnd)}.` },
      {
        kind: "rows",
        rows: [
          ["Receipt no.", r.receiptNumber],
          ["Date paid", formatManilaDay(r.paidAt)],
          ["Paid by", methodLabel(r.method)],
          ...(r.reference ? ([["Reference", r.reference]] as [string, string][]) : []),
          ...r.items.map((item) => [item.label, formatPhp(item.amount_php)] as [string, string]),
        ],
        total: ["Total paid", formatPhp(r.total)],
      },
      { kind: "button", label: "View or print receipt", href: `${appUrl}/app/subscription/receipts/${paymentId}` },
      { kind: "note", text: LETTERHEAD.receiptNote },
    ],
  };
}
