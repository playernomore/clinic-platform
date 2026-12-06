/**
 * Senior/PWD discount math, the same as compute_visit_bill() in 009 (the
 * database is the source of truth; this powers the live preview and demo).
 * Works in centavos so rounding matches Postgres round() for positive numbers.
 *
 *   share = gross - HMO coverage
 *   Senior/PWD + VAT-registered clinic: base = share / 1.12, VAT exempt = share - base
 *   Senior/PWD: discount = 20% of base; due = base - discount
 */
export const SENIOR_PWD_RATE = 0.2;
export const VAT_RATE = 0.12;

export type BillMath = { share: number; vatExempt: number; discount: number; due: number };

const toCents = (peso: number) => Math.round(peso * 100);
const fromCents = (cents: number) => cents / 100;

export function computeBill(gross: number, hmoCovered: number, seniorPwd: boolean, vatRegistered: boolean): BillMath {
  const share = toCents(gross) - toCents(hmoCovered);
  let base = share;
  let vatExempt = 0;
  let discount = 0;
  if (seniorPwd) {
    if (vatRegistered) {
      // round(share / 1.12) = round(share * 25 / 28), in integers.
      base = Math.floor((share * 50 + 28) / 56);
      vatExempt = share - base;
    }
    // round(base * 0.20) = round(base / 5)
    discount = Math.floor((base * 2 + 5) / 10);
  }
  return {
    share: fromCents(share),
    vatExempt: fromCents(vatExempt),
    discount: fromCents(discount),
    due: fromCents(base - discount),
  };
}

/** Parse a peso amount typed by staff ("1,250.50"); null when not a valid amount. */
export function parsePeso(raw: unknown): number | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const text = String(raw).replace(/[₱,\s]/g, "");
  if (text === "") return null;
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) && value <= 1_000_000 ? value : null;
}
