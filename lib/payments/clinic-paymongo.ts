import "server-only";

import { PATIENT_METHODS, type PatientMethod } from "./clinic-paymongo-methods";
import { call } from "./paymongo";

export { PATIENT_METHODS, type PatientMethod };

/**
 * Online payments add-on (035): the clinic's OWN PayMongo account. Patients pay the clinic
 * directly; VELTY never holds the money. These calls run with the clinic's secret key, which the
 * owner pastes once in Settings → Online payments and which is kept encrypted (key-vault.ts).
 * Docs: https://developers.paymongo.com/reference/webhook-resource
 */

export type PaymentMode = "test" | "live";
export const PAID_EVENT = "checkout_session.payment.paid";
/** PayMongo's smallest Checkout amount. */
export const MIN_ONLINE_PHP = 20;

export type KeyPair = { mode: PaymentMode; publicKey: string; secretKey: string };

/** Checks the two keys the owner pasted: same account mode, PayMongo's formats. Never echoes them. */
export function parseKeys(publicRaw: unknown, secretRaw: unknown): { ok: true; keys: KeyPair } | { ok: false; message: string } {
  const publicKey = typeof publicRaw === "string" ? publicRaw.trim() : "";
  const secretKey = typeof secretRaw === "string" ? secretRaw.trim() : "";
  const pub = /^pk_(test|live)_[A-Za-z0-9]{8,100}$/.exec(publicKey);
  const sec = /^sk_(test|live)_[A-Za-z0-9]{8,100}$/.exec(secretKey);
  if (!pub) return { ok: false, message: "The public key should start with pk_test_ or pk_live_. Copy it again from PayMongo." };
  if (!sec) return { ok: false, message: "The secret key should start with sk_test_ or sk_live_. Copy it again from PayMongo." };
  if (pub[1] !== sec[1]) return { ok: false, message: "One key is a test key and the other is live. Paste two test keys, or two live keys." };
  return { ok: true, keys: { mode: pub[1] as PaymentMode, publicKey, secretKey } };
}

export function parseMethods(raw: unknown[]): PatientMethod[] {
  const ids = PATIENT_METHODS.map((m) => m.id) as string[];
  const picked = raw.filter((v): v is PatientMethod => typeof v === "string" && ids.includes(v));
  return [...new Set(picked)];
}

type WebhookResource = { id: string; attributes: { url: string; status: string; secret_key?: string; events?: string[] } };

/**
 * Makes sure the clinic's PayMongo account calls our webhook for paid checkouts, and returns its
 * id and signing secret. Re-connecting reuses the webhook already pointing at our URL (PayMongo
 * keeps one per URL), switched back on if it was off. A wrong key fails here with 401.
 */
export async function ensureWebhook(secretKey: string, url: string, fetcher?: typeof fetch): Promise<{ id: string; secret: string }> {
  const list = await call<{ data: WebhookResource[] }>(secretKey, "GET", "/webhooks", undefined, fetcher);
  const existing = list.data.find((w) => w.attributes.url === url);
  if (existing) {
    if (existing.attributes.status !== "enabled") {
      await call(secretKey, "POST", `/webhooks/${encodeURIComponent(existing.id)}/enable`, undefined, fetcher);
    }
    if (!(existing.attributes.events ?? []).includes(PAID_EVENT)) {
      await call(secretKey, "POST", `/webhooks/${encodeURIComponent(existing.id)}`, { data: { attributes: { events: [PAID_EVENT] } } }, fetcher);
    }
    const secret = existing.attributes.secret_key;
    if (secret) return { id: existing.id, secret };
    const one = await call<{ data: WebhookResource }>(secretKey, "GET", `/webhooks/${encodeURIComponent(existing.id)}`, undefined, fetcher);
    if (!one.data.attributes.secret_key) throw new Error("webhook_secret_missing");
    return { id: existing.id, secret: one.data.attributes.secret_key };
  }
  const created = await call<{ data: WebhookResource }>(
    secretKey,
    "POST",
    "/webhooks",
    { data: { attributes: { url, events: [PAID_EVENT] } } },
    fetcher,
  );
  if (!created.data.attributes.secret_key) throw new Error("webhook_secret_missing");
  return { id: created.data.id, secret: created.data.attributes.secret_key };
}

/** Switches the webhook off when the owner disconnects. Best effort: the keys are wiped either way. */
export async function disableWebhook(secretKey: string, webhookId: string, fetcher?: typeof fetch): Promise<void> {
  await call(secretKey, "POST", `/webhooks/${encodeURIComponent(webhookId)}/disable`, undefined, fetcher);
}

/** Closes an older pay link at PayMongo so only the newest one can be paid. Best effort. */
export async function expireCheckout(secretKey: string, sessionId: string, fetcher?: typeof fetch): Promise<void> {
  await call(secretKey, "POST", `/checkout_sessions/${encodeURIComponent(sessionId)}/expire`, undefined, fetcher);
}

/** Webhook address for one clinic: each clinic has its own webhook and signing secret. */
export function clinicWebhookPath(clinicId: string): string {
  return `/api/payments/clinic/${clinicId}`;
}
