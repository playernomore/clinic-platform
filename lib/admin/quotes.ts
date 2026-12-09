import "server-only";

import type { SalesInvoiceItemRow, SalesInvoiceRow } from "@/types/database";
import {
  demoCreateInvoice,
  demoInvoice,
  demoInvoiceItems,
  demoListInvoices,
  demoPayInvoice,
  demoUpdateInvoice,
} from "@/lib/demo/quote-store";
import { DemoUpgradeError } from "@/lib/demo/upgrade-store";
import { createAdminClient } from "@/lib/supabase/admin";
import type { PlatformAdmin } from "./auth";
import type { AdminResult } from "./data";
import type { CheckedQuote } from "./quote-rules";
import { UPGRADE_ERRORS, upgradeErrorMessage } from "./upgrades";

/**
 * Quote and invoice builder for the VELTY Solutions team (020), on the
 * sales_invoices tables from 014. Paying an invoice runs pay_sales_invoice(),
 * which applies catalog lines to the clinic. Service role only, after
 * requirePlatformAdmin().
 */

export type InvoiceWithTotal = SalesInvoiceRow & { total_php: number };

export async function listInvoices(admin: PlatformAdmin): Promise<InvoiceWithTotal[]> {
  if (admin.mode === "demo") {
    return demoListInvoices().map((row) => ({ ...row, total_php: total(demoInvoiceItems(row.id)) }));
  }
  const db = createAdminClient();
  const { data } = await db.from("sales_invoices").select("*").order("created_at", { ascending: false }).limit(200);
  const rows = (data ?? []) as SalesInvoiceRow[];
  if (!rows.length) return [];
  const { data: items } = await db
    .from("sales_invoice_items")
    .select("invoice_id, amount_php")
    .in("invoice_id", rows.map((row) => row.id));
  const sums = new Map<string, number>();
  for (const item of items ?? []) sums.set(item.invoice_id, (sums.get(item.invoice_id) ?? 0) + Number(item.amount_php));
  return rows.map((row) => ({ ...row, total_php: sums.get(row.id) ?? 0 }));
}

export async function getInvoice(
  admin: PlatformAdmin,
  id: string,
): Promise<{ invoice: SalesInvoiceRow; items: SalesInvoiceItemRow[] } | null> {
  if (admin.mode === "demo") {
    const invoice = demoInvoice(id);
    return invoice ? { invoice, items: demoInvoiceItems(id) } : null;
  }
  const db = createAdminClient();
  const [{ data: invoice }, { data: items }] = await Promise.all([
    db.from("sales_invoices").select("*").eq("id", id).maybeSingle(),
    db.from("sales_invoice_items").select("*").eq("invoice_id", id).order("sort_order"),
  ]);
  if (!invoice) return null;
  return {
    invoice: invoice as SalesInvoiceRow,
    items: ((items ?? []) as SalesInvoiceItemRow[]).map((item) => ({
      ...item,
      unit_price_php: Number(item.unit_price_php),
      amount_php: Number(item.amount_php),
    })),
  };
}

function total(items: Pick<SalesInvoiceItemRow, "amount_php">[]): number {
  return Math.round(items.reduce((sum, item) => sum + Number(item.amount_php), 0) * 100) / 100;
}

export async function createInvoice(
  admin: PlatformAdmin,
  quote: CheckedQuote,
  now: Date,
): Promise<{ ok: true; id: string; message: string } | { ok: false; message: string }> {
  if (admin.mode === "demo") {
    const row = demoCreateInvoice(quote, admin.userId, now);
    return { ok: true, id: row.id, message: `${quote.kind === "quote" ? "Quote" : "Invoice"} ${row.invoice_no} saved.` };
  }
  const db = createAdminClient();
  const { data: invoice, error } = await db
    .from("sales_invoices")
    .insert({
      kind: quote.kind,
      status: "draft",
      clinic_id: quote.clinicId,
      lead_id: quote.leadId,
      bill_to_name: quote.billTo,
      notes: quote.notes,
      created_by: admin.userId,
    })
    .select("id, invoice_no")
    .single();
  if (error || !invoice) return { ok: false, message: "It could not be saved." };
  const { error: lineError } = await db.from("sales_invoice_items").insert(
    quote.lines.map((line, i) => ({
      invoice_id: invoice.id,
      code: line.code,
      description: line.description,
      billing_type: line.billingType,
      quantity: line.quantity,
      unit_price_php: line.unitPricePhp,
      apply_on_payment: true,
      sort_order: i,
    })),
  );
  if (lineError) {
    await db.from("sales_invoices").delete().eq("id", invoice.id);
    return { ok: false, message: "The lines could not be saved." };
  }
  return { ok: true, id: invoice.id, message: `${quote.kind === "quote" ? "Quote" : "Invoice"} ${invoice.invoice_no} saved.` };
}

export type InvoiceAction = "send" | "void" | "convert";

export async function updateInvoice(admin: PlatformAdmin, id: string, action: InvoiceAction, now: Date): Promise<AdminResult> {
  const found = await getInvoice(admin, id);
  if (!found) return { ok: false, message: "Not found." };
  const { invoice } = found;
  if (invoice.status === "paid") return { ok: false, message: "Paid invoices can't be changed." };
  if (invoice.status === "void") return { ok: false, message: "This one is void." };
  if (action === "convert" && invoice.kind !== "quote") return { ok: false, message: "It is already an invoice." };

  const patch =
    action === "send"
      ? { status: "sent" as const }
      : action === "void"
        ? { status: "void" as const, voided_at: now.toISOString() }
        : { kind: "invoice" as const, status: "draft" as const };
  if (admin.mode === "demo") demoUpdateInvoice(id, patch);
  else {
    const { error } = await createAdminClient().from("sales_invoices").update(patch).eq("id", id).neq("status", "paid");
    if (error) return { ok: false, message: "It could not be saved." };
  }
  return {
    ok: true,
    message: action === "send" ? "Marked as sent." : action === "void" ? "Voided." : "Turned into an invoice. Same number, ready to send.",
  };
}

export async function payInvoice(admin: PlatformAdmin, id: string, reference: string | null, now: Date): Promise<AdminResult> {
  if (admin.mode === "demo") {
    try {
      demoPayInvoice(id, reference, admin.userId, now);
    } catch (error) {
      return { ok: false, message: error instanceof DemoUpgradeError ? (UPGRADE_ERRORS[error.message] ?? error.message) : "Something went wrong." };
    }
  } else {
    const { error } = await createAdminClient().rpc("pay_sales_invoice", {
      p_invoice_id: id,
      p_reference: reference,
      p_actor: admin.userId,
    });
    if (error) return { ok: false, message: upgradeErrorMessage(error) };
  }
  return { ok: true, message: "Marked paid. Catalog items were applied to the clinic." };
}
