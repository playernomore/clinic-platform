import "server-only";

import type { SalesInvoiceItemRow, SalesInvoiceRow } from "@/types/database";
import type { CheckedQuote } from "@/lib/admin/quote-rules";
import { demoApplyUpgrade, DemoUpgradeError } from "@/lib/demo/upgrade-store";
import { isUpgradeCode } from "@/lib/plans";

/** In-memory twin of sales_invoices / sales_invoice_items and pay_sales_invoice() for demo mode. */

type Store = { invoices: SalesInvoiceRow[]; items: SalesInvoiceItemRow[]; seq: number };
const KEY = "__veltyDemoQuoteStore";
const holder = globalThis as unknown as Record<string, Store | undefined>;
const store = () => (holder[KEY] ??= { invoices: [], items: [], seq: 0 });

export function demoListInvoices(): SalesInvoiceRow[] {
  return [...store().invoices].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export function demoInvoiceItems(invoiceId: string): SalesInvoiceItemRow[] {
  return store().items.filter((item) => item.invoice_id === invoiceId).sort((a, b) => a.sort_order - b.sort_order);
}

export function demoInvoice(id: string): SalesInvoiceRow | null {
  return store().invoices.find((row) => row.id === id) ?? null;
}

export function demoCreateInvoice(quote: CheckedQuote, actor: string | null, now: Date): SalesInvoiceRow {
  const s = store();
  s.seq += 1;
  const row: SalesInvoiceRow = {
    id: crypto.randomUUID(),
    invoice_no: `VS-${now.getUTCFullYear()}-${String(s.seq).padStart(5, "0")}`,
    kind: quote.kind,
    status: "draft",
    clinic_id: quote.clinicId,
    lead_id: quote.leadId,
    bill_to_name: quote.billTo,
    notes: quote.notes,
    payment_reference: null,
    created_by: actor,
    created_at: now.toISOString(),
    paid_at: null,
    voided_at: null,
  };
  s.invoices.push(row);
  quote.lines.forEach((line, i) => {
    s.items.push({
      id: crypto.randomUUID(),
      invoice_id: row.id,
      code: line.code,
      description: line.description,
      billing_type: line.billingType,
      quantity: line.quantity,
      unit_price_php: line.unitPricePhp,
      amount_php: Math.round(line.quantity * line.unitPricePhp * 100) / 100,
      apply_on_payment: true,
      sort_order: i,
    });
  });
  return row;
}

export function demoUpdateInvoice(id: string, patch: Partial<Pick<SalesInvoiceRow, "kind" | "status" | "voided_at">>): SalesInvoiceRow | null {
  const row = demoInvoice(id);
  if (!row) return null;
  Object.assign(row, patch);
  return row;
}

/** Same rules and error codes as pay_sales_invoice(). */
export function demoPayInvoice(id: string, reference: string | null, actor: string | null, now: Date): SalesInvoiceRow {
  const row = demoInvoice(id);
  if (!row) throw new DemoUpgradeError("not_found");
  if (row.kind !== "invoice" || row.status === "void") throw new DemoUpgradeError("not_payable");
  const lines = demoInvoiceItems(id).filter((line) => line.code && line.apply_on_payment);
  if (!row.clinic_id && lines.length) throw new DemoUpgradeError("clinic_required");
  if (row.status !== "paid" && row.clinic_id) {
    for (const line of lines) {
      if (isUpgradeCode(line.code)) demoApplyUpgrade(row.clinic_id, line.code, line.quantity, actor, now, line.id);
    }
  }
  row.status = "paid";
  row.paid_at ??= now.toISOString();
  if (reference?.trim()) row.payment_reference = reference.trim().slice(0, 120);
  return row;
}
