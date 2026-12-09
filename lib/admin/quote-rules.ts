/**
 * Quote and invoice builder rules (020), shared by the form and the server.
 * Lines come from the add-on / service catalog (they apply to the clinic when
 * the invoice is paid) or are custom (description and price only).
 */

import { UPGRADE_CATALOG, isUpgradeCode, type UpgradeBillingType } from "@/lib/plans";

export type QuoteLineInput = { code: string; description: string; quantity: string; unitPrice: string };

export type QuoteLine = {
  code: string | null;
  description: string;
  billingType: UpgradeBillingType;
  quantity: number;
  unitPricePhp: number;
};

export type QuoteInput = {
  kind: "quote" | "invoice";
  clinicId: string | null;
  leadId: string | null;
  billTo: string;
  notes: string;
  lines: QuoteLineInput[];
};

export type CheckedQuote = {
  kind: "quote" | "invoice";
  clinicId: string | null;
  leadId: string | null;
  billTo: string;
  notes: string | null;
  lines: QuoteLine[];
};

/** The five Done-For-You services, the builder's default lines. */
export const DFY_SERVICE_CODES = [
  "service_setup_branding",
  "service_data_encoding",
  "service_social_booking",
  "service_privacy_kit",
  "service_staff_training",
] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function checkQuote(input: QuoteInput): { ok: true; value: CheckedQuote } | { ok: false; error: string } {
  if (input.kind !== "quote" && input.kind !== "invoice") return { ok: false, error: "Pick quote or invoice." };
  const clinicId = input.clinicId && UUID.test(input.clinicId) ? input.clinicId : null;
  const leadId = !clinicId && input.leadId && UUID.test(input.leadId) ? input.leadId : null;
  const billTo = input.billTo.replace(/\s+/g, " ").trim();
  if (!billTo || billTo.length > 160) return { ok: false, error: "Enter who the quote is for (up to 160 characters)." };
  const notes = input.notes.trim();
  if (notes.length > 2000) return { ok: false, error: "Notes are too long (2,000 characters max)." };

  const lines: QuoteLine[] = [];
  for (const [i, raw] of input.lines.entries()) {
    const description = raw.description.replace(/\s+/g, " ").trim();
    if (!raw.code && !description && !raw.unitPrice.trim()) continue; // empty row
    const quantity = /^\d{1,4}$/.test(raw.quantity.trim()) ? Number(raw.quantity) : NaN;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) return { ok: false, error: `Line ${i + 1}: quantity must be 1 to 1,000.` };
    const priceText = raw.unitPrice.replace(/[,₱\s]/g, "");
    if (!/^\d{1,8}(\.\d{1,2})?$/.test(priceText)) return { ok: false, error: `Line ${i + 1}: enter a price in pesos.` };
    const unitPricePhp = Number(priceText);
    if (raw.code) {
      if (!isUpgradeCode(raw.code)) return { ok: false, error: `Line ${i + 1}: unknown catalog item.` };
      const item = UPGRADE_CATALOG[raw.code];
      const qty = item.stackable ? quantity : 1;
      lines.push({ code: item.code, description: (description || item.name).slice(0, 200), billingType: item.billingType, quantity: qty, unitPricePhp });
    } else {
      if (!description || description.length > 200) return { ok: false, error: `Line ${i + 1}: describe the item (up to 200 characters).` };
      lines.push({ code: null, description, billingType: "one_time", quantity, unitPricePhp });
    }
  }
  if (!lines.length) return { ok: false, error: "Add at least one line." };
  if (lines.length > 30) return { ok: false, error: "Up to 30 lines." };
  return { ok: true, value: { kind: input.kind, clinicId, leadId, billTo, notes: notes || null, lines } };
}

export function quoteTotal(lines: { quantity: number; unitPricePhp: number }[]): number {
  return Math.round(lines.reduce((sum, line) => sum + line.quantity * line.unitPricePhp, 0) * 100) / 100;
}

export const BILLING_TYPE_LABEL: Record<string, string> = {
  subscription: "Monthly package",
  recurring: "Monthly add-on",
  prepaid: "Prepaid credits",
  one_time: "One-time",
};

export const STATUS_VARIANT = { draft: "outline", sent: "secondary", paid: "default", void: "outline" } as const;
