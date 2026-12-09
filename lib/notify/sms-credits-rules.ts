/**
 * SMS credit rules shared by the server, the admin panel and the owner page.
 * One credit per 160-character SMS; longer texts are split into 153-character
 * parts (the provider's own rule). bookingSms() keeps messages to plain
 * characters, so the 160/153 limits hold.
 */

export const SMS_SINGLE = 160;
export const SMS_PART = 153;
/** The owner sees a warning below this balance. */
export const LOW_SMS_CREDITS = 50;

export function smsCreditsFor(text: string): number {
  if (text.length <= SMS_SINGLE) return 1;
  return Math.min(5, Math.ceil(text.length / SMS_PART));
}

export type SmsCreditState = "none" | "low" | "ok";

export function smsCreditState(balance: number): SmsCreditState {
  if (balance <= 0) return "none";
  return balance < LOW_SMS_CREDITS ? "low" : "ok";
}

export const SMS_REASON_LABEL: Record<string, string> = {
  top_up: "Top-up",
  starting_balance: "Starting balance",
  confirmation: "Booking confirmation",
  reminder: "Day-before reminder",
  refund: "Refund (not delivered)",
  adjustment: "Adjustment by VELTY",
};
