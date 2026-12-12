import "server-only";

import { createCheckoutSession, getCheckoutSession, paymongoConfigured, paymongoMethods, paymongoSecretKey, PayMongoError } from "@/lib/payments/paymongo";
import type { StaffContext } from "@/lib/staff/context";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { reportAddonCardOrder } from "@/lib/subscription/card-report";
import { markOrderPaid } from "@/lib/subscription/core-sync";
import { appUrl, ownerEmails } from "@/lib/subscription/data";
import type { AddonOrderRow } from "@/types/database";
import { cartPriceOf, createOrderInvoice, manilaDate } from "./cart";
import { priceCart, type CartLine } from "./cart-rules";

/**
 * 034: pay for a cart of add-ons by credit or debit card (PayMongo Checkout; GCash, Maya,
 * QR Ph and online banking are offered after card). No proof, no review: the PayMongo
 * webhook reads the session back and pays the invoice, which turns every add-on on.
 */

export const CARD_REFERENCE = "PayMongo";

export function cardCheckoutReady(): boolean {
  return isSupabaseConfigured() && paymongoConfigured();
}

export type CardCheckoutResult = { ok: true; url: string } | { ok: false; message: string; status?: number };

export async function startAddonCardCheckout(ctx: StaffContext, lines: CartLine[]): Promise<CardCheckoutResult> {
  if (ctx.role !== "owner") return { ok: false, message: "Only the clinic owner can buy add-ons.", status: 403 };
  if (ctx.mode === "demo") return { ok: false, message: "This is the demo, so payments are switched off here.", status: 403 };
  if (!cardCheckoutReady()) return { ok: false, message: "Card payment isn't switched on yet. Please pay by GCash or bank and send the proof." };

  const priced = priceCart(lines, await cartPriceOf(), ctx.clinic);
  if (!priced.ok) return { ok: false, message: priced.message };
  const db = createAdminClient();

  // An older card checkout the owner never finished is replaced by this one.
  const { data: stale } = await db
    .from("addon_orders")
    .select("id, invoice_id")
    .eq("clinic_id", ctx.clinic.id)
    .eq("status", "pending")
    .eq("method", "online");
  for (const old of stale ?? []) {
    await db.from("addon_orders").update({ status: "cancelled" }).eq("id", old.id).eq("status", "pending");
    await db.from("sales_invoices").update({ status: "void", voided_at: new Date().toISOString() }).eq("id", old.invoice_id).neq("status", "paid");
  }

  const invoice = await createOrderInvoice(ctx, priced.lines);
  if (!invoice) return { ok: false, message: "Your order could not be saved. Please try again.", status: 500 };
  const { data: row, error } = await db
    .from("addon_orders")
    .insert({
      clinic_id: ctx.clinic.id,
      invoice_id: invoice.id,
      amount_php: priced.totalPhp,
      method: "online",
      reference: CARD_REFERENCE,
      paid_on: manilaDate(new Date()),
      submitted_by: ctx.userId,
    })
    .select("id")
    .single();
  if (error || !row) {
    await db.from("sales_invoices").delete().eq("id", invoice.id);
    return { ok: false, message: "Your order could not be saved. Please try again.", status: 500 };
  }

  try {
    const owners = await ownerEmails(ctx.clinic.id);
    const session = await createCheckoutSession(paymongoSecretKey(), {
      amountPhp: priced.totalPhp,
      name: "VELTY Care add-ons",
      description: `${ctx.clinic.name}: ${priced.lines.map((l) => `${l.name}${l.quantity > 1 ? ` x${l.quantity}` : ""}`).join(", ")}`.slice(0, 250),
      reference: row.id,
      methods: paymongoMethods(),
      successUrl: `${appUrl()}/app/settings/addons?paid=${row.id}`,
      cancelUrl: `${appUrl()}/app/settings/addons?cancelled=1`,
      email: owners[0] ?? null,
      metadata: { velty_addon_order_id: row.id, clinic_id: ctx.clinic.id, product: "care" },
    });
    await db.from("addon_orders").update({ checkout_session_id: session.id, checkout_url: session.url }).eq("id", row.id);
    return { ok: true, url: session.url };
  } catch (err) {
    console.error("add-on checkout failed:", err instanceof PayMongoError ? err.code : "network");
    await db.from("addon_orders").update({ status: "cancelled" }).eq("id", row.id);
    await db.from("sales_invoices").update({ status: "void", voided_at: new Date().toISOString() }).eq("id", invoice.id);
    return { ok: false, message: "PayMongo didn't accept the payment request. Please try again in a few minutes." };
  }
}

/** Webhook: a paid PayMongo session for an add-on order. null when the session is not an add-on order. */
export async function applyPaidAddonSession(sessionId: string): Promise<string | null> {
  const db = createAdminClient();
  const { data } = await db.from("addon_orders").select("*").eq("checkout_session_id", sessionId).maybeSingle();
  const order = data as AddonOrderRow | null;
  if (!order) return null;
  if (order.status === "paid") return "already_paid";
  // Read the session back from PayMongo: the source of truth for what was paid.
  const session = await getCheckoutSession(paymongoSecretKey(), sessionId);
  const paid = session.payments.filter((p) => p.status === "paid");
  const total = paid.reduce((sum, p) => sum + p.amountPhp, 0);
  if (!paid.length || total + 0.005 < Number(order.amount_php)) return "not_paid";
  // A paid session wins over a cancel (e.g. the owner started a second checkout but paid the first).
  if (order.status !== "pending") {
    await db.from("addon_orders").update({ status: "pending" }).eq("id", order.id);
    await db.from("sales_invoices").update({ status: "sent", voided_at: null }).eq("id", order.invoice_id).eq("status", "void");
  }
  const ok = await markOrderPaid(
    { id: order.id, clinic_id: order.clinic_id, invoice_id: order.invoice_id, core_request_id: null, reference: paid[0].id.slice(0, 80) },
    "PayMongo",
  );
  if (!ok) throw new Error("addon_apply_failed");
  await db.from("addon_orders").update({ reference: paid[0].id.slice(0, 80) }).eq("id", order.id);
  // VELTY Admin records it as paid (its 0020); the payment sync retries if this does not get through.
  const { data: fresh } = await db.from("addon_orders").select("*").eq("id", order.id).maybeSingle();
  if (fresh) await reportAddonCardOrder(fresh as AddonOrderRow).catch(() => undefined);
  return "applied";
}

/** The owner came back from PayMongo: check that order's session now (same checks as the webhook). */
export async function confirmReturningCheckout(clinicId: string, orderId: string): Promise<void> {
  if (!cardCheckoutReady()) return;
  const { data } = await createAdminClient()
    .from("addon_orders")
    .select("checkout_session_id, status")
    .eq("id", orderId)
    .eq("clinic_id", clinicId)
    .eq("method", "online")
    .maybeSingle();
  if (data?.checkout_session_id && data.status !== "paid") await applyPaidAddonSession(data.checkout_session_id);
}
