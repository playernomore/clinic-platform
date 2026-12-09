import { computeBill } from "@/lib/billing/compute";
import type { DispensaryBatchRow, DispensaryDiscountType } from "@/types/database";

/**
 * Dispensary (018): pure rules shared by the page, the demo store and tests.
 * The database (dispense_sale) is the source of truth for stock and totals.
 */

export const EXPIRY_WARNING_DAYS = 60;

export type ExpiryState = "expired" | "soon" | "ok";

/** Expired = on or before today (Manila); "soon" = within 60 days. */
export function expiryState(expiry: string | null, today: string): ExpiryState {
  if (!expiry || expiry <= today) return "expired";
  const days = (Date.parse(`${expiry}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000;
  return days <= EXPIRY_WARNING_DAYS ? "soon" : "ok";
}

export function tabletsOnHand(batch: Pick<DispensaryBatchRow, "boxes_in_stock" | "tablets_per_box" | "loose_tablets">): number {
  return batch.boxes_in_stock * batch.tablets_per_box + batch.loose_tablets;
}

export type StockLine = {
  name: string;
  /** Unexpired tablets across batches. */
  available: number;
  /** Price of the batch that FEFO would use first. */
  nextPrice: number;
  vatExemptEligible: boolean;
  nextExpiry: string | null;
};

/** One line per medicine (case-insensitive), unexpired stock only, FEFO order inside. */
export function stockByMedicine(batches: DispensaryBatchRow[], today: string): StockLine[] {
  const map = new Map<string, StockLine>();
  const sorted = [...batches]
    .filter((b) => expiryState(b.expiry_date, today) !== "expired" && tabletsOnHand(b) > 0)
    .sort((a, b) => (a.expiry_date ?? "").localeCompare(b.expiry_date ?? "") || a.created_at.localeCompare(b.created_at));
  for (const batch of sorted) {
    const key = batch.medicine_name.toLowerCase();
    const line = map.get(key);
    if (line) line.available += tabletsOnHand(batch);
    else
      map.set(key, {
        name: batch.medicine_name,
        available: tabletsOnHand(batch),
        nextPrice: Number(batch.price_per_tablet),
        vatExemptEligible: batch.is_vat_exempt_eligible,
        nextExpiry: batch.expiry_date,
      });
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export type CartLine = { name: string; quantity: number };

export type SaleAllocation = { batchId: string; lot: string | null; expiry: string | null; quantity: number; price: number; eligible: boolean };

/**
 * FEFO allocation for one medicine, the same order as dispense_sale():
 * earliest expiry first, loose tablets first, opening boxes as needed.
 * Returns null when there is not enough unexpired stock.
 */
export function allocateFefo(batches: DispensaryBatchRow[], name: string, quantity: number, today: string): SaleAllocation[] | null {
  let need = quantity;
  const result: SaleAllocation[] = [];
  const candidates = batches
    .filter((b) => b.medicine_name.toLowerCase() === name.toLowerCase())
    .filter((b) => expiryState(b.expiry_date, today) !== "expired" && tabletsOnHand(b) > 0)
    .sort((a, b) => (a.expiry_date ?? "").localeCompare(b.expiry_date ?? "") || a.created_at.localeCompare(b.created_at));
  for (const batch of candidates) {
    if (need === 0) break;
    const take = Math.min(need, tabletsOnHand(batch));
    result.push({
      batchId: batch.id,
      lot: batch.lot_number,
      expiry: batch.expiry_date,
      quantity: take,
      price: Number(batch.price_per_tablet),
      eligible: batch.is_vat_exempt_eligible,
    });
    need -= take;
  }
  return need === 0 ? result : null;
}

export type SaleMath = { subtotal: number; vatExempt: number; discount: number; total: number };

const cents = (n: number) => Math.round(n * 100);

/** Totals for a set of allocations: Senior/PWD math applies to eligible medicines only. */
export function saleMath(allocations: SaleAllocation[], discount: DispensaryDiscountType, vatRegistered: boolean): SaleMath {
  let eligible = 0;
  let other = 0;
  for (const a of allocations) {
    const amount = cents(a.quantity * a.price);
    if (a.eligible) eligible += amount;
    else other += amount;
  }
  const math = computeBill(eligible / 100, 0, discount !== "none", vatRegistered);
  return {
    subtotal: (eligible + other) / 100,
    vatExempt: math.vatExempt,
    discount: math.discount,
    total: (cents(math.due) + other) / 100,
  };
}

/**
 * "Send e-Rx to dispensary": medicines in stock that the prescription text
 * names, with a quantity when the line says "#30", "x 30" or "30 tabs".
 */
export function cartFromPrescription(text: string, stock: StockLine[]): CartLine[] {
  const lines = text.split(/\r?\n/);
  const names = [...stock].sort((a, b) => b.name.length - a.name.length);
  const mentions = (line: string) => names.find((item) => line.toLowerCase().includes(item.name.toLowerCase()));
  const cart: CartLine[] = [];
  lines.forEach((line, index) => {
    const item = mentions(line);
    if (!item || cart.some((c) => c.name === item.name)) return;
    // The quantity may be on the same line or on its Sig line(s), up to a blank line or the next medicine.
    let block = line.toLowerCase().split(item.name.toLowerCase())[1] ?? "";
    for (let next = index + 1; next < lines.length && lines[next].trim() && !mentions(lines[next]); next++) {
      block += `\n${lines[next].toLowerCase()}`;
    }
    const qty =
      /#\s*(\d{1,4})/.exec(block) ??
      /(?:^|\s)x\s*(\d{1,4})\b/.exec(block) ??
      /\b(\d{1,4})\s*(?:tabs?|tablets?|caps?|capsules?|pcs)\b/.exec(block) ??
      /\b(?:qty|quantity|dispense)\s*:?\s*(\d{1,4})\b/.exec(block);
    cart.push({ name: item.name, quantity: qty ? Math.max(1, Number(qty[1])) : 1 });
  });
  return cart;
}

export const DISCOUNT_LABEL: Record<DispensaryDiscountType, string> = {
  none: "No discount",
  senior_citizen: "Senior Citizen (RA 9994)",
  pwd: "PWD (RA 10754)",
};

/** Today's date in Philippine time, YYYY-MM-DD. */
export function manilaToday(now: Date): string {
  return new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}
