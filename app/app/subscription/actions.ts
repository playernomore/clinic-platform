"use server";

import { redirect } from "next/navigation";

import { getStaffContext } from "@/lib/staff/context";
import { createAdminClient } from "@/lib/supabase/admin";
import { startSubscriptionCheckout } from "@/lib/subscription/data";
import { isBillingCycle } from "@/lib/subscription/rules";
import { PROOF_METHODS, checkProofFile, sendBillingProof, type ProofMethod } from "@/lib/velty-intake";

export type PayState = { message?: string };

/** Owner only: makes a PayMongo Checkout Session for the clinic's package and sends the browser there. */
export async function payAction(_prev: PayState, form: FormData): Promise<PayState> {
  const ctx = await getStaffContext();
  if (!ctx) return { message: "Please sign in again." };
  if (ctx.role !== "owner") return { message: "Only the clinic owner can pay the subscription." };
  if (ctx.mode === "demo") return { message: "This is the demo: payments are switched off here." };
  const cycle = form.get("cycle");
  if (!isBillingCycle(cycle)) return { message: "Choose monthly or yearly." };
  const { data } = await createAdminClient().auth.admin.getUserById(ctx.userId);
  const result = await startSubscriptionCheckout(ctx.clinic.id, cycle, data.user?.email ?? null);
  if (!result.ok) return { message: result.message };
  redirect(result.url);
}

export type ProofState = { message?: string; sent?: boolean };

/**
 * Owner only: sends a GCash, Maya or bank-transfer proof to VELTY Admin (server to server, signed).
 * The founder checks it there; the payment then shows up here like any other.
 */
export async function proofAction(_prev: ProofState, form: FormData): Promise<ProofState> {
  const ctx = await getStaffContext();
  if (!ctx) return { message: "Please sign in again." };
  if (ctx.role !== "owner") return { message: "Only the clinic owner can send a payment proof." };
  if (ctx.mode === "demo") return { message: "This is the demo: payments are switched off here." };

  const method = form.get("method");
  if (typeof method !== "string" || !(PROOF_METHODS as readonly string[]).includes(method)) {
    return { message: "Choose how you paid." };
  }
  const amount = Number(String(form.get("amount") ?? "").replace(/[,\s₱]/g, ""));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) return { message: "Enter the amount you paid, in pesos." };
  const reference = String(form.get("reference") ?? "").trim().slice(0, 120) || null;
  const paidOn = String(form.get("paid_on") ?? "").trim();
  if (paidOn && !/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) return { message: "Enter the payment date." };
  const file = form.get("proof");
  const fileProblem = checkProofFile(file);
  if (fileProblem) return { message: fileProblem };

  const { data } = await createAdminClient().auth.admin.getUserById(ctx.userId);
  const email = data.user?.email;
  if (!email) return { message: "Your account has no email address. Please email billing@veltysolutions.com." };

  const result = await sendBillingProof({
    app: "care",
    tenantId: ctx.clinic.id,
    amountPhp: Math.round(amount * 100) / 100,
    method: method as ProofMethod,
    reference,
    paidOn: paidOn || null,
    submittedBy: email,
    file: file as File,
  });
  return result.ok ? { sent: true } : { message: result.message };
}
