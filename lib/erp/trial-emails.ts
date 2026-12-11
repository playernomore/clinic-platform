import type { EmailContent } from "@/lib/subscription/email-template";
import { formatManilaDay, type TrialReminderStage } from "@/lib/subscription/rules";

/**
 * The words of the Business Management App's trial emails (pure). Sent by
 * lib/erp/reminders.ts from VELTY Care's daily billing run, in the same look
 * as every VELTY billing email (email-template.ts).
 *
 * Payments are recorded by VELTY in the Control Panel for now, so every email
 * points to Settings > Subscription, which has the price and an "Email
 * billing@" button.
 */

export const ERP_PRODUCT = "VELTY Business";

type Business = { name: string; planName: string };

const FOOTER = `You get this email because you have a ${ERP_PRODUCT} account.`;

const PAY =
  "Open Subscription to see your price, then email billing@veltysolutions.com and we send GCash and bank transfer details. Your plan switches on as soon as we record your payment, and a second VELTY app gets 20% off.";

function daysText(days: number): string {
  return `${days} day${days === 1 ? "" : "s"}`;
}

function button(subscribeUrl: string, label = "Choose your plan") {
  return { kind: "button" as const, label, href: subscribeUrl };
}

export function erpTrialReminderEmail(b: Business, stage: TrialReminderStage, daysLeft: number, endsAt: Date, subscribeUrl: string): EmailContent {
  const end = formatManilaDay(endsAt);
  if (stage === "day7") {
    return {
      subject: `${daysText(daysLeft)} left on your ${ERP_PRODUCT} free trial`,
      heading: "How is your first week going?",
      blocks: [
        { kind: "p", text: `${b.name} is one week into the free trial of the ${b.planName} plan. You have ${daysText(daysLeft)} left, until ${end}.` },
        { kind: "p", text: "To get the most from the rest of it: import your items and customers from Excel, record a few real sales and deliveries, and invite your team so everyone works from the same numbers." },
        { kind: "p", text: `Ready to keep it? ${PAY}` },
        button(subscribeUrl),
      ],
      footer: FOOTER,
    };
  }
  if (stage === "day12") {
    return {
      subject: `Your ${ERP_PRODUCT} free trial ends in ${daysText(daysLeft)}`,
      heading: `${daysText(daysLeft)} left on your free trial`,
      blocks: [
        { kind: "p", text: `${b.name}'s free trial of the ${b.planName} plan ends on ${end}.` },
        { kind: "p", text: "Subscribe now to keep your stock, sales, deliveries and reports running without a break." },
        { kind: "p", text: PAY },
        button(subscribeUrl, "Subscribe now"),
      ],
      footer: FOOTER,
    };
  }
  const today = daysLeft <= 0;
  return {
    subject: today ? `Your ${ERP_PRODUCT} free trial ends today` : `Last day of your ${ERP_PRODUCT} free trial`,
    heading: today ? "Your free trial ends today" : "Last day of your free trial",
    blocks: [
      { kind: "p", text: `${b.name}'s free trial ends ${today ? "today" : "tomorrow"}, ${end}.` },
      { kind: "p", text: "After that you get 7 days of grace, then the app becomes read-only: your team can still sign in, view and export everything, but nothing new can be added. Subscribe today and nothing changes." },
      { kind: "p", text: PAY },
      button(subscribeUrl, "Subscribe now"),
    ],
    footer: FOOTER,
  };
}

/** Grace starts: the trial ended, 7 more days of full use. */
export function erpTrialEndedEmail(b: Business, locksAt: Date, subscribeUrl: string): EmailContent {
  return {
    subject: `Your ${ERP_PRODUCT} free trial has ended`,
    heading: "Your free trial has ended",
    blocks: [
      { kind: "p", text: `${b.name}'s free trial has ended. Everything keeps working for 7 more days, until ${formatManilaDay(locksAt)}.` },
      { kind: "p", text: "After that the app becomes read-only: you can still sign in, view and export your data, but you can't add or change anything until you subscribe." },
      { kind: "p", text: PAY },
      button(subscribeUrl, "Subscribe now"),
    ],
    footer: FOOTER,
  };
}

/** Grace ended: the business is read-only. */
export function erpPausedEmail(b: Business, subscribeUrl: string): EmailContent {
  return {
    subject: `Your ${ERP_PRODUCT} account is now read-only`,
    heading: "Your account is read-only",
    blocks: [
      { kind: "p", text: `${b.name}'s free trial and 7-day grace period have ended, so the app is now read-only.` },
      { kind: "p", text: "Your data is safe. Your team can still sign in, view and export everything. Subscribe any time to switch everything back on right away." },
      { kind: "p", text: PAY },
      button(subscribeUrl, "Subscribe and reactivate"),
    ],
    footer: FOOTER,
  };
}
