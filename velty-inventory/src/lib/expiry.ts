/** Expiry helpers. Dates are ISO yyyy-mm-dd strings in Philippine time. */
export const NEAR_EXPIRY_DAYS = 60;

export type ExpiryStatus = "expired" | "near" | "ok";

export function manilaToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(now);
}

function dayNumber(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

export function daysUntil(expiry: string, today: string = manilaToday()): number {
  return dayNumber(expiry) - dayNumber(today);
}

/** Sellable only while expiry_date > today, the same rule as the FEFO RPC. */
export function expiryStatus(expiry: string, today: string = manilaToday()): ExpiryStatus {
  const days = daysUntil(expiry, today);
  if (days <= 0) return "expired";
  if (days <= NEAR_EXPIRY_DAYS) return "near";
  return "ok";
}

export function addDays(iso: string, days: number): string {
  return new Date((dayNumber(iso) + days) * 86_400_000).toISOString().slice(0, 10);
}
