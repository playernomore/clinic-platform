import { NextResponse } from "next/server";

import { logAudit } from "@/lib/staff/audit";
import { getStaffContext } from "@/lib/staff/context";
import { submitPaymentProof } from "@/lib/subscription/proofs";
import { PROOF_MAX_BYTES, isBillingCycle, isProofMethod } from "@/lib/subscription/rules";
import { currentTime } from "@/lib/time";

const TOO_LARGE = "The image is too large. The limit is 5 MB.";

function fail(message: string, status = 400) {
  return NextResponse.json({ ok: false, message }, { status });
}

/**
 * POST /api/subscription/proof (multipart): the clinic owner sends a GCash or
 * bank payment screenshot for VELTY to review (030). Owner only, same origin.
 * Fields: cycle, amount, method, reference, paidOn (YYYY-MM-DD), note?, file.
 */
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host || new URL(origin).host !== host) return fail("Please reload the page and try again.", 403);
  if (Number(request.headers.get("content-length") ?? 0) > PROOF_MAX_BYTES + 64 * 1024) return fail(TOO_LARGE, 413);

  const ctx = await getStaffContext();
  if (!ctx) return fail("Please sign in again.", 401);
  if (ctx.role !== "owner") return fail("Only the clinic owner can send payment proofs.", 403);
  if (ctx.mode === "demo") return fail("This is the demo, so payments are switched off here.", 403);

  const form = await request.formData().catch(() => null);
  if (!form) return fail("Something went wrong. Please try again.");
  const cycle = form.get("cycle");
  if (!isBillingCycle(cycle)) return fail("Choose monthly or yearly.");
  const amount = Math.round(Number(form.get("amount")) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) return fail("Enter the amount you paid in pesos.");
  const method = form.get("method");
  if (!isProofMethod(method)) return fail("Choose how you paid.");
  const reference = String(form.get("reference") ?? "").trim();
  if (reference.length < 4 || reference.length > 80) return fail("Enter the reference number from your GCash or bank receipt.");
  const paidOnRaw = String(form.get("paidOn") ?? "");
  const paidOn = /^\d{4}-\d{2}-\d{2}$/.test(paidOnRaw) ? new Date(`${paidOnRaw}T12:00:00+08:00`) : null;
  const now = currentTime();
  if (!paidOn || Number.isNaN(paidOn.getTime()) || paidOn.getTime() > now.getTime() + 86_400_000 || paidOn.getTime() < now.getTime() - 60 * 86_400_000) {
    return fail("Enter the date you paid (within the last 60 days).");
  }
  const noteRaw = String(form.get("note") ?? "").trim();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Attach a screenshot or photo of your payment.");
  if (file.size > PROOF_MAX_BYTES) return fail(TOO_LARGE, 413);

  const result = await submitPaymentProof({
    clinicId: ctx.clinic.id,
    userId: ctx.userId,
    cycle,
    amountPhp: amount,
    method,
    reference,
    paidOn,
    note: noteRaw ? noteRaw.slice(0, 300) : null,
    bytes: new Uint8Array(await file.arrayBuffer()),
  });
  if (!result.ok) {
    const messages = {
      bad_image: "Use a clear PNG or JPG screenshot, up to 5 MB.",
      already_pending: "Your last proof is still being checked. We'll update this page once it's reviewed.",
      not_found: "Clinic not found.",
      unknown: "The proof could not be saved. Please try again.",
    } as const;
    return fail(messages[result.error], result.error === "unknown" ? 500 : 400);
  }
  await logAudit(ctx, "subscription.proof_submitted", "clinics", ctx.clinic.id, { payment_id: result.payment.id }).catch(() => undefined);
  return NextResponse.json({ ok: true, message: "Thank you! VELTY will check your payment, usually within one business day." });
}
