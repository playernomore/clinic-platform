/**
 * Payments in VELTY Admin (api.veltysolutions.com, Worker velty-core-api), both signed with
 * VELTY_INTAKE_SECRET like the trial and support calls in ./intake.ts:
 *
 *   POST /v1/billing-proofs  a copy of the owner's payment proof, for the founder to review in VELTY Admin
 *                            (with line_items: one payment for a cart of add-ons, 032)
 *   POST /v1/subscription    where the clinic stands in VELTY Admin, with its last 5 payments
 *   POST /v1/card-payments   a card payment PayMongo confirmed, recorded there as already approved (0020)
 *
 * Care keeps its own proof, receipt and paid period (030). VELTY Admin only decides: see
 * lib/subscription/core-sync.ts, which applies an approval or refusal made there to Care's own proof.
 * Never throws.
 */

import { callCore, coreApiUrl, signIntake } from "./intake";
import type { ProofMethod } from "@/lib/subscription/rules";

const APP = "care";

/** VELTY Admin knows GCash, Maya and bank transfer. "Other" is filed as a bank transfer. */
export function adminPaymentMethod(method: ProofMethod): "gcash" | "maya" | "bank_transfer" {
  if (method === "gcash") return "gcash";
  if (method === "paymaya") return "maya";
  return "bank_transfer";
}

export type ProofCopy = {
  clinicId: string;
  amountPhp: number;
  method: ProofMethod;
  reference: string;
  paidOn: Date;
  submittedBy: string; // email
  bytes: Uint8Array;
  contentType: "image/png" | "image/jpeg";
  /** 032: an add-on order. VELTY Admin then files it as one payment for these add-ons (its 0019). */
  lineItems?: { code: string; name: string; quantity: number; amount_centavos: number }[];
};

export type ProofCopyResult =
  | { sent: true; requestId: string }
  | { sent: false; reason: "not_configured" | "not_linked" | "already_pending" | "refused" | "network" };

/** Manila date (YYYY-MM-DD) of a moment. */
function manilaDate(at: Date): string {
  return new Date(at.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
}

/** Sends a copy of the proof to VELTY Admin's Billing. */
export async function sendProofToAdmin(copy: ProofCopy, fetcher: typeof fetch = fetch, timeoutMs = 15_000): Promise<ProofCopyResult> {
  const secret = process.env.VELTY_INTAKE_SECRET?.trim();
  if (!secret || secret.length < 32) return { sent: false, reason: "not_configured" };
  try {
    const form = new FormData();
    form.set("tenant_id", copy.clinicId);
    form.set("amount_centavos", String(Math.round(copy.amountPhp * 100)));
    form.set("payment_method", adminPaymentMethod(copy.method));
    form.set("payment_reference", copy.reference.slice(0, 120));
    form.set("paid_on", manilaDate(copy.paidOn));
    form.set("submitted_by", copy.submittedBy);
    if (copy.lineItems?.length) form.set("line_items", JSON.stringify(copy.lineItems));
    const ext = copy.contentType === "image/png" ? "png" : "jpg";
    form.set("proof", new Blob([copy.bytes as BlobPart], { type: copy.contentType }), `proof.${ext}`);

    // The signature covers the exact bytes sent, so build the multipart body first.
    const packed = new Request("https://velty.invalid/", { method: "POST", body: form });
    const body = new Uint8Array(await packed.arrayBuffer());
    const headers = {
      "Content-Type": packed.headers.get("content-type") ?? "",
      ...(await signIntake(secret, APP, Date.now() / 1000, body)),
    };
    const response = await fetcher(`${coreApiUrl()}/v1/billing-proofs`, {
      method: "POST",
      headers,
      body,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const json = (await response.json().catch(() => null)) as { id?: string } | null;
    if (response.status === 201 && json?.id) return { sent: true, requestId: json.id };
    if (response.status === 404) return { sent: false, reason: "not_linked" };
    if (response.status === 409) return { sent: false, reason: "already_pending" };
    if (response.status === 401) console.error("velty core /v1/billing-proofs: signature refused (VELTY_INTAKE_SECRET differs)");
    else console.error("velty core /v1/billing-proofs failed:", response.status);
    return { sent: false, reason: "refused" };
  } catch (error) {
    console.error("velty core /v1/billing-proofs failed:", error instanceof Error ? error.name : "unknown");
    return { sent: false, reason: "network" };
  }
}

export type AdminPayment = {
  id: string;
  /** 'addons': an add-on order (VELTY Admin 0019). Missing on older VELTY Admin versions. */
  kind?: "subscription" | "addons";
  status: "pending" | "under_review" | "approved" | "rejected";
  amount_centavos: number;
  sent_at: string;
  reviewed_at: string | null;
  covers_until: string;
  rejection_reason: string | null;
};

export type AdminSubscription =
  | { linked: false }
  | {
      linked: true;
      status: "trialing" | "active" | "past_due" | "suspended" | "cancelled";
      plan_code: string;
      billing_cycle: string;
      trial_ends_at: string | null;
      paid_from: string | null;
      paid_until: string | null;
      payments: AdminPayment[];
    };

export type CardPaymentReport = {
  clinicId: string;
  amountPhp: number;
  /** PayMongo's payment id (pay_…). One record per id in VELTY Admin. */
  reference: string;
  paidOn: Date;
  periodStart: Date;
  periodEnd: Date;
  /** An add-on order: its lines. A subscription payment has none and moves the paid period there. */
  lineItems?: { code: string; name: string; quantity: number; amount_centavos: number }[];
};

/**
 * POST /v1/card-payments (VELTY Admin 0020): a card payment PayMongo already confirmed, recorded there as
 * approved with no proof. Safe to send again: the same reference returns the first record. Never throws.
 */
export async function reportCardPayment(report: CardPaymentReport, fetcher: typeof fetch = fetch): Promise<ProofCopyResult> {
  const answer = await callCore<{ billing_request_id?: string }>(
    "/v1/card-payments",
    {
      tenant_id: report.clinicId,
      amount_centavos: Math.round(report.amountPhp * 100),
      reference: report.reference,
      paid_on: manilaDate(report.paidOn),
      period_start: manilaDate(report.periodStart),
      period_end: manilaDate(report.periodEnd),
      ...(report.lineItems?.length ? { line_items: report.lineItems } : {}),
    },
    fetcher,
  );
  if (answer.ok && answer.data.billing_request_id) return { sent: true, requestId: answer.data.billing_request_id };
  if (answer.status === 0) return { sent: false, reason: "not_configured" };
  if (answer.status === 404) return { sent: false, reason: "not_linked" };
  if (answer.status !== 401) console.error("velty core /v1/card-payments failed:", answer.status, answer.ok ? "" : (answer.message ?? ""));
  return { sent: false, reason: "refused" };
}

/**
 * POST /v1/online-payments (VELTY Admin 0021): whether this clinic's own PayMongo is connected for the
 * Online payments add-on, and when a patient last paid through it. Status only: no keys, amounts or
 * patient details ever go to VELTY Admin. Never throws.
 */
export async function reportOnlinePayments(
  report: { clinicId: string; status: "off" | "test" | "live"; lastPaidAt?: Date | null },
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  const answer = await callCore<{ status?: string }>(
    "/v1/online-payments",
    {
      tenant_id: report.clinicId,
      status: report.status,
      ...(report.lastPaidAt ? { last_paid_at: report.lastPaidAt.toISOString() } : {}),
    },
    fetcher,
  );
  return answer.ok;
}
