import "server-only";

import { PRICE_LIST_CODE, type UpgradeCode } from "@/lib/plans";
import { getAddonList } from "@/lib/prices";
import { isSafeImage, sniffImage } from "@/lib/settings/image-check";
import type { StaffContext } from "@/lib/staff/context";
import { createAdminClient } from "@/lib/supabase/admin";
import { ownerEmails } from "@/lib/subscription/data";
import { PROOF_BUCKET } from "@/lib/subscription/proofs";
import { PROOF_MAX_BYTES, type ProofMethod } from "@/lib/subscription/rules";
import { sendProofToAdmin } from "@/lib/velty-core/billing";
import type { AddonOrderRow, SalesInvoiceItemRow } from "@/types/database";
import { priceCart, type CartLine, type PricedLine } from "./cart-rules";

/**
 * 032: the owner pays for a cart of add-ons with one proof.
 *
 *   1. The cart becomes a sales_invoice (014) with one line per add-on, at today's price list.
 *   2. The proof image goes to the private subscription-proofs bucket, and an addon_orders row
 *      ties it to the invoice. One order waits for review per clinic.
 *   3. A copy goes to VELTY Admin with the lines (one billing request for the whole cart).
 *   4. When it is approved there, core-sync.ts pays the invoice: pay_sales_invoice() turns
 *      every add-on on. A refusal voids the invoice. Clinics not yet in VELTY Admin are
 *      paid from the old control panel's invoice page, which the sync then notices.
 */

export type OrderInput = {
  lines: CartLine[];
  method: ProofMethod;
  reference: string;
  paidOn: Date;
  note: string | null;
  bytes: Uint8Array;
};

export type OrderResult =
  | { ok: true; order: AddonOrderRow; totalPhp: number }
  | { ok: false; message: string; status?: number };

/** Price of an add-on from the live price list (VELTY Admin), if listed. */
export async function cartPriceOf(): Promise<(code: UpgradeCode) => number | undefined> {
  const list = await getAddonList();
  const byCode = new Map([...list.care, ...list.all].map((row) => [row.code, row.price]));
  return (code) => byCode.get(code) ?? byCode.get(PRICE_LIST_CODE[code] ?? "");
}

/** Manila date (YYYY-MM-DD). */
export function manilaDate(at: Date): string {
  return new Date(at.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
}

/** The cart as a sent sales_invoice with one line per add-on (014). null if it could not be saved. */
export async function createOrderInvoice(ctx: StaffContext, lines: PricedLine[]): Promise<{ id: string } | null> {
  const db = createAdminClient();
  const { data: invoice, error: invoiceError } = await db
    .from("sales_invoices")
    .insert({
      kind: "invoice",
      status: "sent",
      clinic_id: ctx.clinic.id,
      bill_to_name: ctx.clinic.name.slice(0, 160),
      notes: "Add-ons ordered by the clinic owner in VELTY Care.",
      created_by: ctx.userId,
    })
    .select("id")
    .single();
  if (invoiceError || !invoice) return null;
  const items: Omit<SalesInvoiceItemRow, "id" | "amount_php">[] = lines.map((line, i) => ({
    invoice_id: invoice.id,
    code: line.code,
    description: line.name,
    billing_type: line.code === "addon_sms_500" ? "prepaid" : "recurring",
    quantity: line.quantity,
    unit_price_php: line.unitPhp,
    apply_on_payment: true,
    sort_order: i + 1,
  }));
  const { error: itemsError } = await db.from("sales_invoice_items").insert(items);
  if (itemsError) {
    await db.from("sales_invoices").delete().eq("id", invoice.id);
    return null;
  }
  return invoice;
}

export async function placeAddonOrder(ctx: StaffContext, input: OrderInput): Promise<OrderResult> {
  if (ctx.role !== "owner") return { ok: false, message: "Only the clinic owner can buy add-ons.", status: 403 };
  if (ctx.mode === "demo") return { ok: false, message: "This is the demo, so payments are switched off here.", status: 403 };

  const priced = priceCart(input.lines, await cartPriceOf(), ctx.clinic);
  if (!priced.ok) return { ok: false, message: priced.message };

  const mime = sniffImage(input.bytes);
  if (!mime || input.bytes.length > PROOF_MAX_BYTES || !isSafeImage(input.bytes, mime)) {
    return { ok: false, message: "Use a clear PNG or JPG screenshot, up to 5 MB." };
  }

  const db = createAdminClient();
  const { data: waiting } = await db
    .from("addon_orders")
    .select("id")
    .eq("clinic_id", ctx.clinic.id)
    .eq("status", "pending")
    .neq("method", "online")
    .limit(1);
  if (waiting?.length) {
    return { ok: false, message: "Your last add-on payment is still being checked. You can order more once it's reviewed." };
  }

  // 1. the invoice: one line per add-on
  const invoice = await createOrderInvoice(ctx, priced.lines);
  if (!invoice) return { ok: false, message: "Your order could not be saved. Please try again.", status: 500 };
  const removeInvoice = () => db.from("sales_invoices").delete().eq("id", invoice.id);

  // 2. the proof and the order
  const path = `${ctx.clinic.id}/${crypto.randomUUID()}.${mime === "image/png" ? "png" : "jpg"}`;
  const upload = await db.storage.from(PROOF_BUCKET).upload(path, input.bytes, { contentType: mime, upsert: false });
  if (upload.error) {
    await removeInvoice();
    return { ok: false, message: "The screenshot could not be saved. Please try again.", status: 500 };
  }
  const { data: row, error } = await db
    .from("addon_orders")
    .insert({
      clinic_id: ctx.clinic.id,
      invoice_id: invoice.id,
      amount_php: priced.totalPhp,
      method: input.method,
      reference: input.reference,
      paid_on: manilaDate(input.paidOn),
      note: input.note,
      proof_path: path,
      submitted_by: ctx.userId,
    })
    .select("*")
    .single();
  if (error || !row) {
    await db.storage.from(PROOF_BUCKET).remove([path]);
    await removeInvoice();
    return error?.code === "23505"
      ? { ok: false, message: "Your last add-on payment is still being checked." }
      : { ok: false, message: "Your order could not be saved. Please try again.", status: 500 };
  }
  const order = row as AddonOrderRow;

  // 3. a copy for VELTY Admin. Best effort: the order is saved here either way.
  const owners = await ownerEmails(ctx.clinic.id);
  if (owners[0]) {
    const copy = await sendProofToAdmin({
      clinicId: ctx.clinic.id,
      amountPhp: priced.totalPhp,
      method: input.method,
      reference: input.reference,
      paidOn: input.paidOn,
      submittedBy: owners[0],
      bytes: input.bytes,
      contentType: mime,
      lineItems: priced.lines.map((line) => ({
        code: line.code,
        name: line.name,
        quantity: line.quantity,
        amount_centavos: Math.round(line.amountPhp * 100),
      })),
    });
    if (copy.sent) {
      await db.from("addon_orders").update({ core_request_id: copy.requestId }).eq("id", order.id);
      order.core_request_id = copy.requestId;
    }
  }
  return { ok: true, order, totalPhp: priced.totalPhp };
}

export type OrderWithLines = AddonOrderRow & { lines: { name: string; quantity: number; amount_php: number }[] };

/** The clinic's add-on orders, newest first, with their lines (owner's Add-ons page). */
export async function listAddonOrders(clinicId: string, limit = 10): Promise<OrderWithLines[]> {
  const db = createAdminClient();
  const { data } = await db
    .from("addon_orders")
    .select("*")
    .eq("clinic_id", clinicId)
    .order("created_at", { ascending: false })
    .limit(limit);
  const orders = (data ?? []) as AddonOrderRow[];
  if (!orders.length) return [];
  const { data: items } = await db
    .from("sales_invoice_items")
    .select("invoice_id, description, quantity, amount_php, sort_order")
    .in("invoice_id", orders.map((o) => o.invoice_id))
    .order("sort_order");
  return orders.map((order) => ({
    ...order,
    lines: (items ?? [])
      .filter((item) => item.invoice_id === order.invoice_id)
      .map((item) => ({ name: item.description, quantity: item.quantity, amount_php: Number(item.amount_php) })),
  }));
}
