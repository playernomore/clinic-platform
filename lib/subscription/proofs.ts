import "server-only";

import { isSafeImage, sniffImage } from "@/lib/settings/image-check";
import { createAdminClient } from "@/lib/supabase/admin";
import type { BillingCycle, Json, SubscriptionPaymentRow } from "@/types/database";
import { sendProofToAdmin } from "@/lib/velty-core/billing";
import { applyPayment, getPayment, loadClinic, ownerEmails, quoteFor, sendReceipt } from "./data";
import { PROOF_MAX_BYTES, type ProofMethod, type LineItem } from "./rules";

/**
 * 030: GCash / bank payment proofs for the VELTY Care subscription.
 * The clinic owner uploads a screenshot at /settings/billing. A copy goes to
 * VELTY Admin's Billing (031); the founder approves or refuses it there and
 * core-sync.ts applies that here. Clinics not in VELTY Admin yet are still
 * reviewed in the old control panel.
 * Approving runs the same apply_subscription_payment() as every other
 * payment (receipt number, paid period, clinic active).
 * Callers check who is asking first (owner context, platform admin).
 */

export const PROOF_BUCKET = "subscription-proofs";

export type ProofInput = {
  clinicId: string;
  userId: string;
  cycle: BillingCycle;
  amountPhp: number;
  method: ProofMethod;
  reference: string;
  paidOn: Date;
  note: string | null;
  bytes: Uint8Array;
};

export type ProofResult =
  | { ok: true; payment: SubscriptionPaymentRow }
  | { ok: false; error: "bad_image" | "already_pending" | "not_found" | "unknown" };

/** Quote lines, plus one line for any difference from what the owner says they paid. */
function itemsFor(quote: { items: LineItem[]; total: number }, amountPhp: number): LineItem[] {
  return Math.abs(quote.total - amountPhp) < 0.005
    ? quote.items
    : [...quote.items, { label: "Difference from the quoted amount", amount_php: Math.round((amountPhp - quote.total) * 100) / 100 }];
}

export async function submitPaymentProof(input: ProofInput): Promise<ProofResult> {
  const mime = sniffImage(input.bytes);
  if (!mime || input.bytes.length > PROOF_MAX_BYTES || !isSafeImage(input.bytes, mime)) return { ok: false, error: "bad_image" };
  const clinic = await loadClinic(input.clinicId);
  if (!clinic) return { ok: false, error: "not_found" };

  const db = createAdminClient();
  const { data: waiting } = await db
    .from("subscription_payments")
    .select("id")
    .eq("clinic_id", clinic.id)
    .eq("provider", "proof")
    .eq("status", "pending")
    .limit(1);
  if (waiting?.length) return { ok: false, error: "already_pending" };

  // {clinic_id}/{uuid}.ext: no names or amounts in the path.
  const path = `${clinic.id}/${crypto.randomUUID()}.${mime === "image/png" ? "png" : "jpg"}`;
  const upload = await db.storage.from(PROOF_BUCKET).upload(path, input.bytes, { contentType: mime, upsert: false });
  if (upload.error) {
    console.error("subscription proof upload failed:", upload.error.message);
    return { ok: false, error: "unknown" };
  }

  const [quote, owners] = await Promise.all([quoteFor(clinic, input.cycle), ownerEmails(clinic.id)]);
  const { data: row, error } = await db
    .from("subscription_payments")
    .insert({
      clinic_id: clinic.id,
      provider: "proof",
      plan_tier: clinic.plan_tier,
      cycle: input.cycle,
      amount_php: input.amountPhp,
      line_items: itemsFor(quote, input.amountPhp) as unknown as Json,
      method: input.method,
      reference: input.reference,
      note: input.note,
      // When the owner says they paid. Approval sets the confirmed date.
      paid_at: input.paidOn.toISOString(),
      proof_path: path,
      submitted_by: input.userId,
      bill_to_email: owners[0] ?? null,
    })
    .select("*")
    .single();
  if (error || !row) {
    await db.storage.from(PROOF_BUCKET).remove([path]);
    // 23505: the one-pending-proof index (two uploads at once).
    return { ok: false, error: error?.code === "23505" ? "already_pending" : "unknown" };
  }

  // A copy for VELTY Admin. Best effort: if it isn't sent, the proof is still saved here.
  const payment = row as SubscriptionPaymentRow;
  if (owners[0]) {
    const copy = await sendProofToAdmin({
      clinicId: clinic.id,
      amountPhp: input.amountPhp,
      method: input.method,
      reference: input.reference,
      paidOn: input.paidOn,
      submittedBy: owners[0],
      bytes: input.bytes,
      contentType: mime,
    });
    if (copy.sent) {
      await db.from("subscription_payments").update({ core_request_id: copy.requestId }).eq("id", payment.id);
      payment.core_request_id = copy.requestId;
    }
  }
  return { ok: true, payment };
}

/** The clinic's proofs, newest first (owner's billing page). */
export async function listClinicProofs(clinicId: string, limit = 20): Promise<SubscriptionPaymentRow[]> {
  const { data } = await createAdminClient()
    .from("subscription_payments")
    .select("*")
    .eq("clinic_id", clinicId)
    .eq("provider", "proof")
    .order("created_at", { ascending: false })
    .limit(limit);
  return (data ?? []) as SubscriptionPaymentRow[];
}

export type PendingProof = SubscriptionPaymentRow & { clinic_name: string; clinic_slug: string; quoted_php: number };

/** Every proof waiting for review, oldest first (VELTY Admin). */
export async function listPendingProofs(): Promise<PendingProof[]> {
  const db = createAdminClient();
  const { data } = await db
    .from("subscription_payments")
    .select("*")
    .eq("provider", "proof")
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(100);
  const rows = (data ?? []) as SubscriptionPaymentRow[];
  if (!rows.length) return [];
  const { data: clinics } = await db
    .from("clinics")
    .select("id, name, slug")
    .in("id", [...new Set(rows.map((r) => r.clinic_id))]);
  const byId = new Map((clinics ?? []).map((c) => [c.id, c]));
  return rows.map((row) => {
    const quoted = (Array.isArray(row.line_items) ? (row.line_items as LineItem[]) : [])
      .filter((item) => item.label !== "Difference from the quoted amount")
      .reduce((sum, item) => sum + Number(item.amount_php || 0), 0);
    return {
      ...row,
      clinic_name: byId.get(row.clinic_id)?.name ?? "Unknown clinic",
      clinic_slug: byId.get(row.clinic_id)?.slug ?? "",
      quoted_php: Math.round(quoted * 100) / 100,
    };
  });
}

/** Short-lived link to the proof image (VELTY Admin only). */
export async function proofImageUrl(paymentId: string): Promise<string | null> {
  const payment = await getPayment(paymentId);
  if (!payment?.proof_path || payment.provider !== "proof") return null;
  const { data } = await createAdminClient().storage.from(PROOF_BUCKET).createSignedUrl(payment.proof_path, 120);
  return data?.signedUrl ?? null;
}

export type ReviewResult = { ok: true; payment: SubscriptionPaymentRow } | { ok: false; message: string };

export async function approveProof(input: {
  paymentId: string;
  amountPhp: number;
  paidAt: Date;
  reviewedBy: string;
  emailReceipt: boolean;
}): Promise<ReviewResult> {
  const payment = await getPayment(input.paymentId);
  if (!payment || payment.provider !== "proof") return { ok: false, message: "Proof not found." };
  if (payment.status !== "pending") return { ok: false, message: "This proof was already reviewed." };
  const clinic = await loadClinic(payment.clinic_id);
  if (!clinic) return { ok: false, message: "Clinic not found." };
  const db = createAdminClient();
  const quote = await quoteFor(clinic, payment.cycle);
  const { error } = await db
    .from("subscription_payments")
    .update({
      amount_php: input.amountPhp,
      line_items: itemsFor(quote, input.amountPhp) as unknown as Json,
      reviewed_by: input.reviewedBy,
      reviewed_at: new Date().toISOString(),
      recorded_by: input.reviewedBy,
    })
    .eq("id", payment.id)
    .eq("status", "pending");
  if (error) return { ok: false, message: "The proof could not be updated." };
  try {
    const paid = await applyPayment(payment.id, input.paidAt, null, payment.method);
    if (input.emailReceipt) await sendReceipt(paid.id).catch(() => undefined);
    return { ok: true, payment: paid };
  } catch {
    return { ok: false, message: "Saved, but the paid period could not be updated. Check the clinic and try again." };
  }
}

export async function rejectProof(input: { paymentId: string; reason: string; reviewedBy: string }): Promise<ReviewResult> {
  const payment = await getPayment(input.paymentId);
  if (!payment || payment.provider !== "proof") return { ok: false, message: "Proof not found." };
  if (payment.status !== "pending") return { ok: false, message: "This proof was already reviewed." };
  const { data, error } = await createAdminClient()
    .from("subscription_payments")
    .update({
      status: "failed",
      failure_reason: input.reason,
      reviewed_by: input.reviewedBy,
      reviewed_at: new Date().toISOString(),
    })
    .eq("id", payment.id)
    .eq("status", "pending")
    .select("*")
    .single();
  if (error || !data) return { ok: false, message: "The proof could not be updated." };
  return { ok: true, payment: data as SubscriptionPaymentRow };
}
