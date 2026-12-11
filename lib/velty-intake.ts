import "server-only";

/**
 * Sends a customer's payment proof (GCash, Maya or bank transfer) to VELTY Admin, server to server.
 * The request is signed with this app's own secret (VELTY_INTAKE_SECRET, a Worker secret; never
 * NEXT_PUBLIC_). VELTY Admin checks the signature, stores the file in its private bucket and lists
 * the payment under Billing for the founder to approve.
 *
 * Signature: hex HMAC-SHA256(secret, "<app>.<unix seconds>.<hex SHA-256 of the body>"),
 * sent as X-Velty-App, X-Velty-Timestamp and X-Velty-Signature.
 */

export const PROOF_METHODS = ["gcash", "maya", "bank_transfer"] as const;
export type ProofMethod = (typeof PROOF_METHODS)[number];
export const MAX_PROOF_BYTES = 10 * 1024 * 1024;
const PROOF_TYPES = ["image/jpeg", "image/png", "application/pdf"];

const INTAKE_URL = () => process.env.VELTY_INTAKE_URL || "https://api.veltysolutions.com/v1/billing-proofs";
const secret = () => process.env.VELTY_INTAKE_SECRET ?? "";

/** True when this deployment can send proofs (the secret is set). */
export function isProofIntakeEnabled(): boolean {
  return secret().length >= 32;
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

async function sign(app: string, body: ArrayBuffer) {
  const ts = String(Math.floor(Date.now() / 1000));
  const bodyHash = hex(await crypto.subtle.digest("SHA-256", body));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${app}.${ts}.${bodyHash}`));
  return { "X-Velty-App": app, "X-Velty-Timestamp": ts, "X-Velty-Signature": hex(sig) };
}

export type ProofInput = {
  app: "care" | "studio";
  tenantId: string;
  amountPhp: number;
  method: ProofMethod;
  reference: string | null;
  paidOn: string | null;
  submittedBy: string;
  file: File;
};

export type ProofResult = { ok: true } | { ok: false; message: string };

/** Checks the file in the app first, so the customer hears about a wrong file at once. */
export function checkProofFile(file: unknown): string | null {
  if (!(file instanceof File) || file.size === 0) return "Attach a photo or PDF of your payment.";
  if (file.size > MAX_PROOF_BYTES) return "The file is larger than 10 MB.";
  if (!PROOF_TYPES.includes(file.type)) return "Only JPG, PNG or PDF files are accepted.";
  return null;
}

export async function sendBillingProof(input: ProofInput): Promise<ProofResult> {
  if (!isProofIntakeEnabled()) return { ok: false, message: "Sending proofs here is not switched on yet. Please email billing@veltysolutions.com." };
  const form = new FormData();
  form.set("tenant_id", input.tenantId);
  form.set("amount_centavos", String(Math.round(input.amountPhp * 100)));
  form.set("payment_method", input.method);
  if (input.reference) form.set("payment_reference", input.reference);
  if (input.paidOn) form.set("paid_on", input.paidOn);
  form.set("submitted_by", input.submittedBy);
  form.set("proof", input.file, input.file.name || "proof");

  // Serialise once so the signature covers exactly the bytes that are sent.
  const draft = new Request(INTAKE_URL(), { method: "POST", body: form });
  const body = await draft.arrayBuffer();
  const headers = { ...(await sign(input.app, body)), "Content-Type": draft.headers.get("Content-Type") ?? "" };

  try {
    const res = await fetch(INTAKE_URL(), { method: "POST", body, headers, signal: AbortSignal.timeout(20_000) });
    if (res.ok) return { ok: true };
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    // VELTY Admin's messages are written for customers (not linked yet, already waiting, wrong file).
    if (res.status === 404 || res.status === 409 || res.status === 400 || res.status === 413 || res.status === 415) {
      return { ok: false, message: data?.error ?? "VELTY could not accept this proof." };
    }
    console.error("billing proof intake failed", res.status, data?.error);
    return { ok: false, message: "We couldn't send your proof just now. Please try again, or email billing@veltysolutions.com." };
  } catch (err) {
    console.error("billing proof intake unreachable", err);
    return { ok: false, message: "We couldn't send your proof just now. Please try again, or email billing@veltysolutions.com." };
  }
}
