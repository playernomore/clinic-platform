import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { callCore, intakeConfigured } from "@/lib/velty-core/intake";
import type { AdminPayment, AdminSubscription } from "@/lib/velty-core/billing";
import type { AddonOrderRow, SubscriptionPaymentRow } from "@/types/database";
import { reportUnsentCardPayments } from "./card-report";
import { approveProof, rejectProof } from "./proofs";

/**
 * Applies payment decisions made in VELTY Admin to Care's own proofs (031) and add-on orders (032).
 *
 * A proof the owner sends is saved in Care and a copy goes to VELTY Admin (core_request_id).
 * When the founder approves or refuses that copy in VELTY Admin, this finds Care's proof by the
 * id and runs the same approveProof / rejectProof as the old control panel: receipt number,
 * paid period, clinic unlocked, receipt email. Runs when the owner opens Billing and in the
 * daily billing cron. Safe to run twice: a proof that is no longer pending is left alone.
 */

export const ADMIN_REVIEWER = "VELTY Admin";

export type SyncResult = { approved: number; rejected: number };

export type WaitingOrder = Pick<AddonOrderRow, "id" | "clinic_id" | "invoice_id" | "core_request_id" | "reference">;

async function waitingOrders(clinicId: string | null): Promise<WaitingOrder[]> {
  let query = createAdminClient()
    .from("addon_orders")
    .select("id, clinic_id, invoice_id, core_request_id, reference")
    .eq("status", "pending")
    .limit(200);
  if (clinicId) query = query.eq("clinic_id", clinicId);
  const { data } = await query;
  return (data ?? []) as WaitingOrder[];
}

/**
 * 032: pays an approved add-on order's invoice (pay_sales_invoice turns every add-on on, once)
 * and marks the order paid. Also used when the old control panel already paid the invoice.
 */
export async function markOrderPaid(order: WaitingOrder, reviewedBy: string): Promise<boolean> {
  const db = createAdminClient();
  const { error } = await db.rpc("pay_sales_invoice", { p_invoice_id: order.invoice_id, p_reference: order.reference, p_actor: null });
  if (error) {
    console.error("add-on order not applied:", error.message);
    return false;
  }
  await db
    .from("addon_orders")
    .update({ status: "paid", reviewed_by: reviewedBy, reviewed_at: new Date().toISOString() })
    .eq("id", order.id)
    .eq("status", "pending");
  return true;
}

async function markOrderRejected(order: WaitingOrder, reason: string): Promise<void> {
  const db = createAdminClient();
  await db
    .from("addon_orders")
    .update({ status: "rejected", rejection_reason: reason, reviewed_by: ADMIN_REVIEWER, reviewed_at: new Date().toISOString() })
    .eq("id", order.id)
    .eq("status", "pending");
  await db.from("sales_invoices").update({ status: "void", voided_at: new Date().toISOString() }).eq("id", order.invoice_id).neq("status", "paid");
}

/** Orders whose invoice was already paid elsewhere (old control panel): mark them paid. */
async function settleOrdersPaidElsewhere(orders: WaitingOrder[]): Promise<WaitingOrder[]> {
  if (!orders.length) return orders;
  const { data } = await createAdminClient()
    .from("sales_invoices")
    .select("id, status")
    .in("id", orders.map((o) => o.invoice_id));
  const status = new Map((data ?? []).map((row) => [row.id, row.status]));
  const left: WaitingOrder[] = [];
  for (const order of orders) {
    if (status.get(order.invoice_id) === "paid") await markOrderPaid(order, "Control Panel");
    else if (status.get(order.invoice_id) === "void") await markOrderRejected(order, "Cancelled by VELTY Solutions.");
    else left.push(order);
  }
  return left;
}

/** What to do with each waiting proof, from VELTY Admin's answer. Pure, for tests. */
export function decisionsFor(
  waiting: Pick<SubscriptionPaymentRow, "id" | "core_request_id">[],
  payments: AdminPayment[],
): { paymentId: string; admin: AdminPayment }[] {
  const byId = new Map(payments.map((p) => [p.id, p]));
  const out: { paymentId: string; admin: AdminPayment }[] = [];
  for (const row of waiting) {
    const admin = row.core_request_id ? byId.get(row.core_request_id) : undefined;
    if (admin && (admin.status === "approved" || admin.status === "rejected")) out.push({ paymentId: row.id, admin });
  }
  return out;
}

async function waitingProofs(clinicId: string | null) {
  let query = createAdminClient()
    .from("subscription_payments")
    .select("id, clinic_id, core_request_id, paid_at")
    .eq("provider", "proof")
    .eq("status", "pending")
    .not("core_request_id", "is", null)
    .limit(200);
  if (clinicId) query = query.eq("clinic_id", clinicId);
  const { data } = await query;
  return (data ?? []) as Pick<SubscriptionPaymentRow, "id" | "clinic_id" | "core_request_id" | "paid_at">[];
}

/** Checks VELTY Admin for one clinic's waiting proofs and add-on orders. Never throws. */
export async function syncClinicPayments(clinicId: string, timeoutMs = 6_000): Promise<SyncResult> {
  const result: SyncResult = { approved: 0, rejected: 0 };
  try {
    // Card payments VELTY Admin has not recorded yet (sent when paid; this retries).
    await reportUnsentCardPayments(clinicId).catch(() => undefined);
    const orders = (await settleOrdersPaidElsewhere(await waitingOrders(clinicId))).filter((o) => o.core_request_id);
    if (!intakeConfigured()) return result;
    const waiting = await waitingProofs(clinicId);
    if (!waiting.length && !orders.length) return result;
    const answer = await callCore<AdminSubscription>("/v1/subscription", { tenant_id: clinicId }, fetch, timeoutMs);
    if (!answer.ok || !answer.data.linked) return result;

    for (const { paymentId, admin } of decisionsFor(waiting, answer.data.payments)) {
      const row = waiting.find((w) => w.id === paymentId)!;
      if (admin.status === "approved") {
        const done = await approveProof({
          paymentId,
          amountPhp: admin.amount_centavos / 100,
          // when the owner says they paid, as the old panel defaulted to
          paidAt: row.paid_at ? new Date(row.paid_at) : new Date(admin.reviewed_at ?? Date.now()),
          reviewedBy: ADMIN_REVIEWER,
          emailReceipt: true,
        });
        if (done.ok) result.approved += 1;
        else console.error("velty admin approval not applied:", done.message);
      } else {
        const done = await rejectProof({
          paymentId,
          reason: (admin.rejection_reason || "Refused in VELTY Admin.").slice(0, 200),
          reviewedBy: ADMIN_REVIEWER,
        });
        if (done.ok) result.rejected += 1;
      }
    }

    // 032: add-on orders, matched the same way by the id VELTY Admin gave them.
    for (const { paymentId, admin } of decisionsFor(orders.map((o) => ({ id: o.id, core_request_id: o.core_request_id })), answer.data.payments)) {
      const order = orders.find((o) => o.id === paymentId)!;
      if (admin.status === "approved") {
        if (await markOrderPaid(order, ADMIN_REVIEWER)) result.approved += 1;
      } else {
        await markOrderRejected(order, (admin.rejection_reason || "Refused in VELTY Admin.").slice(0, 200));
        result.rejected += 1;
      }
    }
  } catch (error) {
    console.error("velty admin payment sync failed:", error instanceof Error ? error.message : "unknown");
  }
  return result;
}

/** The daily cron: every clinic with a proof or an add-on order waiting. */
export async function syncAllPayments(): Promise<SyncResult & { clinics: number }> {
  const total = { approved: 0, rejected: 0, clinics: 0 };
  // Paid card orders that were never switched on (dynamic import: card-checkout imports this file).
  await import("@/lib/upgrades/card-checkout").then((m) => m.recoverPaidCardOrders(null)).catch(() => undefined);
  await reportUnsentCardPayments(null).catch(() => undefined);
  const clinics = [
    ...new Set([...(await waitingProofs(null)).map((w) => w.clinic_id), ...(await waitingOrders(null)).map((o) => o.clinic_id)]),
  ];
  for (const clinicId of clinics) {
    const one = await syncClinicPayments(clinicId, 10_000);
    total.approved += one.approved;
    total.rejected += one.rejected;
    total.clinics += 1;
  }
  return total;
}
