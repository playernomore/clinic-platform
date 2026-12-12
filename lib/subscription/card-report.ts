import "server-only";

import { getCheckoutSession, paymongoConfigured, paymongoSecretKey } from "@/lib/payments/paymongo";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportCardPayment } from "@/lib/velty-core/billing";
import { intakeConfigured } from "@/lib/velty-core/intake";
import type { AddonOrderRow, SubscriptionPaymentRow } from "@/types/database";

/**
 * Card payments (PayMongo) go to VELTY Admin as already-approved billing records (its 0020), so the
 * founder sees every peso there. Sent when the payment lands, and again from the payment sync for any
 * that did not get through (VELTY Admin keeps one record per PayMongo payment id). Never throws.
 */

const PAY_ID = /^[A-Za-z0-9_-]{4,120}$/;

/** A date column (YYYY-MM-DD, read as midday Manila) or a timestamp. */
function asDate(value: string): Date {
  return value.length === 10 ? new Date(`${value}T12:00:00+08:00`) : new Date(value);
}

function addMonths(at: Date, months: number): Date {
  const d = new Date(at);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}

/** An add-on order paid by card. Finds PayMongo's payment id first if the order does not have it yet. */
export async function reportAddonCardOrder(order: AddonOrderRow): Promise<void> {
  if (order.method !== "online" || order.status !== "paid" || order.core_request_id || !intakeConfigured()) return;
  const db = createAdminClient();
  let reference = order.reference;
  if (!reference.startsWith("pay_") && order.checkout_session_id && paymongoConfigured()) {
    const session = await getCheckoutSession(paymongoSecretKey(), order.checkout_session_id).catch(() => null);
    const paid = session?.payments.find((p) => p.status === "paid");
    if (paid && PAY_ID.test(paid.id)) {
      reference = paid.id;
      await db.from("addon_orders").update({ reference }).eq("id", order.id);
    }
  }
  if (!reference.startsWith("pay_")) return;
  const { data: items } = await db
    .from("sales_invoice_items")
    .select("code, description, quantity, amount_php, sort_order")
    .eq("invoice_id", order.invoice_id)
    .order("sort_order");
  const paidOn = asDate(order.paid_on);
  const result = await reportCardPayment({
    clinicId: order.clinic_id,
    amountPhp: Number(order.amount_php),
    reference,
    paidOn,
    periodStart: paidOn,
    periodEnd: addMonths(paidOn, 1),
    lineItems: (items ?? []).map((item) => ({
      code: item.code ?? "addon",
      name: item.description,
      quantity: item.quantity,
      amount_centavos: Math.round(Number(item.amount_php) * 100),
    })),
  });
  if (result.sent) await db.from("addon_orders").update({ core_request_id: result.requestId }).eq("id", order.id);
}

/** A subscription payment PayMongo confirmed (renewal or first payment). */
export async function reportSubscriptionCardPayment(row: SubscriptionPaymentRow): Promise<void> {
  if (row.provider !== "paymongo" || row.status !== "paid" || row.core_request_id || !intakeConfigured()) return;
  const reference = row.provider_payment_id;
  if (!reference || !PAY_ID.test(reference) || !row.period_start || !row.period_end) return;
  const result = await reportCardPayment({
    clinicId: row.clinic_id,
    amountPhp: Number(row.amount_php),
    reference,
    paidOn: new Date(row.paid_at ?? row.created_at),
    periodStart: asDate(row.period_start),
    periodEnd: asDate(row.period_end),
  });
  if (result.sent) await createAdminClient().from("subscription_payments").update({ core_request_id: result.requestId }).eq("id", row.id);
}

/** Card payments of one clinic (or all) that VELTY Admin has not recorded yet. */
export async function reportUnsentCardPayments(clinicId: string | null): Promise<void> {
  if (!intakeConfigured()) return;
  const db = createAdminClient();
  let orders = db.from("addon_orders").select("*").eq("method", "online").eq("status", "paid").is("core_request_id", null).limit(50);
  let subs = db.from("subscription_payments").select("*").eq("provider", "paymongo").eq("status", "paid").is("core_request_id", null).limit(50);
  if (clinicId) {
    orders = orders.eq("clinic_id", clinicId);
    subs = subs.eq("clinic_id", clinicId);
  }
  const [{ data: o }, { data: s }] = await Promise.all([orders, subs]);
  for (const order of (o ?? []) as AddonOrderRow[]) await reportAddonCardOrder(order).catch(() => undefined);
  for (const row of (s ?? []) as SubscriptionPaymentRow[]) await reportSubscriptionCardPayment(row).catch(() => undefined);
}
