import "server-only";

import {
  CHECKOUT_PAID_EVENT,
  PATIENT_METHODS,
  PayMongoError,
  createCheckoutSession,
  createRefund,
  createWebhook,
  disableWebhook,
  getCheckoutSession,
  listWebhooks,
  parseEvent,
  verifySignature,
} from "@/lib/payments/paymongo";
import { seal, unseal } from "@/lib/security/secret-box";
import { appUrl } from "@/lib/subscription/data";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ClinicVideoSettingsRow, VideoConsultRow } from "@/types/database";

/**
 * 035: each clinic's OWN PayMongo account. Patients pay the clinic directly;
 * VELTY never holds patient money. The secret key is sealed at rest
 * (CLINIC_SECRET_KEY) and only ever read here, on the server.
 * A payment is confirmed two ways, whichever comes first: the clinic's
 * webhook (created for them when they connect) or reading the Checkout
 * Session back when the patient returns or their waiting room refreshes.
 */

const SECRET_KEY_PATTERN = /^sk_(test|live)_[A-Za-z0-9]{10,100}$/;

export function isPayMongoSecretKey(value: string): boolean {
  return SECRET_KEY_PATTERN.test(value);
}

export function clinicWebhookUrl(clinicId: string): string {
  return `${appUrl()}/api/payments/paymongo/clinic/${clinicId}`;
}

export async function loadVideoSettings(clinicId: string): Promise<ClinicVideoSettingsRow | null> {
  const { data } = await createAdminClient().from("clinic_video_settings").select("*").eq("clinic_id", clinicId).maybeSingle();
  return data ?? null;
}

function clinicKey(settings: ClinicVideoSettingsRow | null): string | null {
  if (!settings?.paymongo_secret_enc) return null;
  try {
    return unseal(settings.paymongo_secret_enc);
  } catch {
    return null;
  }
}

export type ConnectResult = { ok: true; webhook: boolean } | { ok: false; message: string };

/** Checks the key with PayMongo, creates the clinic's webhook, and stores both sealed. */
export async function connectClinicPayMongo(clinicId: string, secretKey: string, actor: string): Promise<ConnectResult> {
  if (!isPayMongoSecretKey(secretKey)) {
    return { ok: false, message: "That doesn't look like a PayMongo secret key. It starts with sk_live_ (or sk_test_ for testing)." };
  }
  let existing: { id: string; url: string }[];
  try {
    existing = await listWebhooks(secretKey);
  } catch (error) {
    const status = error instanceof PayMongoError ? error.status : 0;
    return {
      ok: false,
      message: status === 401 ? "PayMongo did not accept this key. Copy the secret key again from PayMongo > Developers." : "PayMongo could not be reached. Please try again.",
    };
  }

  // A webhook so payments confirm even if the patient closes the page. Best effort:
  // the waiting room also reads the payment back from PayMongo.
  const url = clinicWebhookUrl(clinicId);
  let webhook: { id: string; secret: string } | null = null;
  if (!existing.some((w) => w.url === url)) {
    webhook = await createWebhook(secretKey, url, [CHECKOUT_PAID_EVENT]).catch(() => null);
  }

  const db = createAdminClient();
  const previous = await loadVideoSettings(clinicId);
  const { error } = await db.from("clinic_video_settings").upsert({
    clinic_id: clinicId,
    paymongo_secret_enc: seal(secretKey),
    paymongo_key_hint: secretKey.slice(-4),
    paymongo_live: secretKey.startsWith("sk_live_"),
    paymongo_webhook_id: webhook?.id ?? previous?.paymongo_webhook_id ?? null,
    paymongo_webhook_secret_enc: webhook ? seal(webhook.secret) : (previous?.paymongo_webhook_secret_enc ?? null),
    paymongo_connected_at: new Date().toISOString(),
    updated_by: actor,
    updated_at: new Date().toISOString(),
  });
  if (error) return { ok: false, message: "The key could not be saved. Please try again." };
  return { ok: true, webhook: !!(webhook ?? previous?.paymongo_webhook_id) };
}

/** Forgets the keys and switches video consults off (the webhook is disabled). */
export async function disconnectClinicPayMongo(clinicId: string, actor: string): Promise<void> {
  const settings = await loadVideoSettings(clinicId);
  const key = clinicKey(settings);
  if (key && settings?.paymongo_webhook_id) await disableWebhook(key, settings.paymongo_webhook_id).catch(() => undefined);
  await createAdminClient()
    .from("clinic_video_settings")
    .update({
      enabled: false,
      paymongo_secret_enc: null,
      paymongo_key_hint: null,
      paymongo_live: null,
      paymongo_webhook_id: null,
      paymongo_webhook_secret_enc: null,
      paymongo_connected_at: null,
      updated_by: actor,
      updated_at: new Date().toISOString(),
    })
    .eq("clinic_id", clinicId);
  await createAdminClient().from("doctor_presence").update({ status: "offline" }).eq("clinic_id", clinicId);
}

/** A PayMongo Checkout for one video visit. Tries every method, then card only. */
export async function startConsultCheckout(
  consult: VideoConsultRow,
  input: { clinicName: string; doctorName: string; successUrl: string; cancelUrl: string },
): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
  const key = clinicKey(await loadVideoSettings(consult.clinic_id));
  if (!key) return { ok: false, message: "Online payment isn't available at this clinic right now." };
  const base = {
    amountPhp: Number(consult.fee_php),
    name: "Online video consultation",
    description: `${input.clinicName}: video consultation with ${input.doctorName}`.slice(0, 250),
    // The reference and metadata carry our id only, never the patient's name.
    reference: consult.id,
    successUrl: input.successUrl,
    cancelUrl: input.cancelUrl,
    email: null,
    metadata: { video_consult_id: consult.id, clinic_id: consult.clinic_id },
  };
  let session: { id: string; url: string } | null = null;
  for (const methods of [PATIENT_METHODS, ["card"]]) {
    try {
      session = await createCheckoutSession(key, { ...base, methods });
      break;
    } catch (error) {
      if (!(error instanceof PayMongoError) || error.status >= 500 || error.status === 401) break;
    }
  }
  if (!session) return { ok: false, message: "We couldn't open the payment page. Please try again in a moment." };
  await createAdminClient().rpc("video_consult_set_session", { p_id: consult.id, p_session_id: session.id });
  return { ok: true, url: session.url };
}

/**
 * Reads the consult's Checkout Session back from PayMongo and, if it was paid
 * in full, turns it into a paid visit. Returns the consult as it now stands.
 */
export async function confirmConsultPayment(consult: VideoConsultRow): Promise<VideoConsultRow> {
  if (consult.paid_at || !consult.paymongo_session_id || !["pending_payment", "expired"].includes(consult.status)) return consult;
  const key = clinicKey(await loadVideoSettings(consult.clinic_id));
  if (!key) return consult;
  const session = await getCheckoutSession(key, consult.paymongo_session_id).catch(() => null);
  const paid = session?.payments.find((p) => p.status === "paid");
  if (!session || !paid) return consult;
  const { data, error } = await createAdminClient().rpc("video_consult_mark_paid", {
    p_id: consult.id,
    p_payment_id: paid.id,
    p_amount_php: paid.amountPhp,
    p_livemode: session.livemode,
  });
  if (error) {
    console.error("video_consult_mark_paid failed:", error.message);
    return consult;
  }
  return data ?? consult;
}

/** The clinic's webhook: verify with that clinic's signing secret, then read back. */
export async function handleClinicWebhook(
  clinicId: string,
  rawBody: string,
  signature: string | null,
): Promise<{ status: number; body: string }> {
  const settings = await loadVideoSettings(clinicId);
  if (!settings?.paymongo_webhook_secret_enc) return { status: 404, body: "unknown" };
  let secret: string;
  try {
    secret = unseal(settings.paymongo_webhook_secret_enc);
  } catch {
    return { status: 500, body: "error" };
  }
  const event = parseEvent(rawBody);
  if (!event) return { status: 400, body: "bad_event" };
  if (!verifySignature(signature, rawBody, secret, event.livemode)) return { status: 401, body: "bad_signature" };
  if (event.type !== CHECKOUT_PAID_EVENT || !event.sessionId) return { status: 200, body: "ignored" };

  const { data: consult } = await createAdminClient()
    .from("video_consults")
    .select("*")
    .eq("clinic_id", clinicId)
    .eq("paymongo_session_id", event.sessionId)
    .maybeSingle();
  if (!consult) return { status: 200, body: "unknown_session" };
  const after = await confirmConsultPayment(consult);
  // Not confirmed yet (PayMongo did not answer): 500 makes PayMongo retry.
  return after.paid_at ? { status: 200, body: "ok" } : { status: 500, body: "retry" };
}

export type RefundResult = { ok: true } | { ok: false; message: string };

/** Full refund through the clinic's PayMongo, then marked refunded. */
export async function refundConsult(consult: VideoConsultRow, actor: string): Promise<RefundResult> {
  if (consult.status === "refunded") return { ok: true };
  if (consult.status !== "refund_due" || !consult.paymongo_payment_id || consult.fee_php == null) {
    return { ok: false, message: "This visit has no payment to refund." };
  }
  const key = clinicKey(await loadVideoSettings(consult.clinic_id));
  if (!key) return { ok: false, message: "Connect PayMongo again to send refunds." };
  let refundId: string;
  try {
    refundId = (
      await createRefund(key, {
        paymentId: consult.paymongo_payment_id,
        amountPhp: Number(consult.fee_php),
        notes: `Video consultation ${consult.id} not held`,
      })
    ).id;
  } catch (error) {
    const code = error instanceof PayMongoError ? error.code : "error";
    return { ok: false, message: `PayMongo refused the refund (${code}). You can refund it from your PayMongo dashboard instead.` };
  }
  const { error } = await createAdminClient().rpc("video_consult_mark_refunded", { p_id: consult.id, p_refund_id: refundId, p_actor: actor });
  if (error) return { ok: false, message: "The refund was sent, but could not be saved here. Please refresh." };
  return { ok: true };
}

/** Marks a refund done outside VELTY Care (from the PayMongo dashboard). */
export async function markConsultRefundedManually(consult: VideoConsultRow, actor: string): Promise<RefundResult> {
  const { error } = await createAdminClient().rpc("video_consult_mark_refunded", { p_id: consult.id, p_refund_id: null, p_actor: actor });
  return error ? { ok: false, message: "Could not save. Please refresh and try again." } : { ok: true };
}
