import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { callCore, intakeConfigured } from "@/lib/velty-core/intake";
import type { AdminPayment, AdminSubscription } from "@/lib/velty-core/billing";
import type { SubscriptionPaymentRow } from "@/types/database";
import { approveProof, rejectProof } from "./proofs";

/**
 * Applies payment decisions made in VELTY Admin to Care's own proofs (031).
 *
 * A proof the owner sends is saved in Care and a copy goes to VELTY Admin (core_request_id).
 * When the founder approves or refuses that copy in VELTY Admin, this finds Care's proof by the
 * id and runs the same approveProof / rejectProof as the old control panel: receipt number,
 * paid period, clinic unlocked, receipt email. Runs when the owner opens Billing and in the
 * daily billing cron. Safe to run twice: a proof that is no longer pending is left alone.
 */

export const ADMIN_REVIEWER = "VELTY Admin";

export type SyncResult = { approved: number; rejected: number };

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

/** Checks VELTY Admin for one clinic's waiting proofs. Never throws. */
export async function syncClinicPayments(clinicId: string, timeoutMs = 6_000): Promise<SyncResult> {
  const result: SyncResult = { approved: 0, rejected: 0 };
  if (!intakeConfigured()) return result;
  try {
    const waiting = await waitingProofs(clinicId);
    if (!waiting.length) return result;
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
  } catch (error) {
    console.error("velty admin payment sync failed:", error instanceof Error ? error.message : "unknown");
  }
  return result;
}

/** The daily cron: every clinic with a proof waiting in VELTY Admin. */
export async function syncAllPayments(): Promise<SyncResult & { clinics: number }> {
  const total = { approved: 0, rejected: 0, clinics: 0 };
  if (!intakeConfigured()) return total;
  const clinics = [...new Set((await waitingProofs(null)).map((w) => w.clinic_id))];
  for (const clinicId of clinics) {
    const one = await syncClinicPayments(clinicId, 10_000);
    total.approved += one.approved;
    total.rejected += one.rejected;
    total.clinics += 1;
  }
  return total;
}
