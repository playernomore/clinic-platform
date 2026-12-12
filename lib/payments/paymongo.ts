import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * VELTY's own PayMongo account, for clinics paying their VELTY Care
 * subscription (024). Same client as VELTYStudio's lib/payments/paymongo.ts,
 * but the keys are VELTY's, set as Worker secrets by the VELTY team:
 *   PAYMONGO_SECRET_KEY      sk_test_... or sk_live_...
 *   PAYMONGO_WEBHOOK_SECRET  whsk_... (from the webhook created in PayMongo)
 *   PAYMONGO_METHODS         optional, comma list; default below
 * Amounts at PayMongo are in centavos; everything outside this file is in pesos.
 * Docs: https://developers.paymongo.com/docs/checkout-implementation
 */

const API = "https://api.paymongo.com/v1";
export const CHECKOUT_PAID_EVENT = "checkout_session.payment.paid";
export const PAYMENT_FAILED_EVENT = "payment.failed";

/** Credit or debit card only (Jefferson, 2026-12-12: no GCash, Maya or bank in Care). */
export const DEFAULT_METHODS = ["card"];

export function paymongoConfigured(): boolean {
  return /^sk_(test|live)_/.test(process.env.PAYMONGO_SECRET_KEY ?? "") && !!process.env.PAYMONGO_WEBHOOK_SECRET;
}

export function paymongoSecretKey(): string {
  const key = process.env.PAYMONGO_SECRET_KEY ?? "";
  if (!/^sk_(test|live)_/.test(key)) throw new PayMongoError(0, "not_configured");
  return key;
}

export function paymongoLive(): boolean {
  return (process.env.PAYMONGO_SECRET_KEY ?? "").startsWith("sk_live_");
}

export function paymongoMethods(): string[] {
  const list = (process.env.PAYMONGO_METHODS ?? "")
    .split(",")
    .map((m) => m.trim().toLowerCase())
    .filter((m) => /^[a-z_]{2,30}$/.test(m));
  return list.length ? list : DEFAULT_METHODS;
}

export class PayMongoError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

type Fetcher = typeof fetch;

async function call<T>(secretKey: string, method: "GET" | "POST", path: string, body?: unknown, fetcher: Fetcher = fetch): Promise<T> {
  const response = await fetcher(`${API}${path}`, {
    method,
    headers: {
      authorization: `Basic ${Buffer.from(`${secretKey}:`).toString("base64")}`,
      accept: "application/json",
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  const json = (await response.json().catch(() => null)) as { errors?: { code?: string }[] } | null;
  if (!response.ok) {
    const code = json?.errors?.[0]?.code ?? (response.status === 401 ? "unauthorized" : "paymongo_error");
    throw new PayMongoError(response.status, code);
  }
  return json as T;
}

export type CheckoutInput = {
  amountPhp: number;
  name: string;
  description: string;
  reference: string;
  methods: string[];
  successUrl: string;
  cancelUrl: string;
  email: string | null;
  metadata: Record<string, string>;
};

export async function createCheckoutSession(
  secretKey: string,
  input: CheckoutInput,
  fetcher?: Fetcher,
): Promise<{ id: string; url: string }> {
  const res = await call<{ data: { id: string; attributes: { checkout_url: string } } }>(
    secretKey,
    "POST",
    "/checkout_sessions",
    {
      data: {
        attributes: {
          line_items: [{ name: input.name, amount: Math.round(input.amountPhp * 100), currency: "PHP", quantity: 1 }],
          payment_method_types: input.methods,
          description: input.description,
          reference_number: input.reference,
          success_url: input.successUrl,
          cancel_url: input.cancelUrl,
          send_email_receipt: false,
          show_description: true,
          show_line_items: true,
          ...(input.email ? { billing: { email: input.email } } : {}),
          metadata: input.metadata,
        },
      },
    },
    fetcher,
  );
  return { id: res.data.id, url: res.data.attributes.checkout_url };
}

export type SessionPayment = { id: string; amountPhp: number; status: string; method: string };

/** Reads a Checkout Session back from PayMongo: the source of truth for what was paid. */
export async function getCheckoutSession(
  secretKey: string,
  sessionId: string,
  fetcher?: Fetcher,
): Promise<{ id: string; livemode: boolean; payments: SessionPayment[]; methodUsed: string | null }> {
  type Raw = {
    data: {
      id: string;
      attributes: {
        livemode?: boolean;
        payment_method_used?: string | null;
        payments?: { id: string; attributes: { amount: number; status: string; source?: { type?: string } | null } }[];
      };
    };
  };
  const res = await call<Raw>(secretKey, "GET", `/checkout_sessions/${encodeURIComponent(sessionId)}`, undefined, fetcher);
  const attrs = res.data.attributes;
  const methodUsed = attrs.payment_method_used ?? null;
  return {
    id: res.data.id,
    livemode: attrs.livemode === true,
    methodUsed,
    payments: (attrs.payments ?? []).map((p) => ({
      id: p.id,
      amountPhp: p.attributes.amount / 100,
      status: p.attributes.status,
      method: p.attributes.source?.type ?? methodUsed ?? "other",
    })),
  };
}

/**
 * Paymongo-Signature: "t=<unix>,te=<test sig>,li=<live sig>". The signature is
 * HMAC-SHA256 (hex) of "<t>.<raw body>" with the webhook's secret key.
 */
export function verifySignature(header: string | null, rawBody: string, webhookSecret: string, live: boolean): boolean {
  if (!header) return false;
  const parts = new Map(
    header.split(",").map((part) => {
      const [k, ...v] = part.trim().split("=");
      return [k, v.join("=")] as const;
    }),
  );
  const t = parts.get("t");
  const given = parts.get(live ? "li" : "te");
  if (!t || !given || !/^[0-9a-f]{64}$/i.test(given)) return false;
  const expected = createHmac("sha256", webhookSecret).update(`${t}.${rawBody}`).digest("hex");
  return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(given.toLowerCase(), "hex"));
}

/** The event type and the Checkout Session id inside a webhook body, or null. */
export function parseEvent(rawBody: string): { type: string; livemode: boolean; sessionId: string | null } | null {
  try {
    const json = JSON.parse(rawBody) as {
      data?: { attributes?: { type?: string; livemode?: boolean; data?: { id?: string; type?: string } } };
    };
    const attrs = json.data?.attributes;
    if (!attrs?.type) return null;
    const inner = attrs.data;
    const sessionId = inner?.type === "checkout_session" && typeof inner.id === "string" ? inner.id : null;
    return { type: attrs.type, livemode: attrs.livemode === true, sessionId };
  } catch {
    return null;
  }
}


/** A failed payment's own metadata (copied from the Checkout Session), for payment.failed events. */
export function parseFailedPayment(rawBody: string): { paymentId: string | null; metadata: Record<string, string>; reason: string | null } | null {
  try {
    const json = JSON.parse(rawBody) as {
      data?: {
        attributes?: {
          type?: string;
          data?: {
            id?: string;
            attributes?: {
              metadata?: Record<string, unknown> | null;
              last_payment_error?: { failed_message?: string; failed_code?: string } | null;
              failed_message?: string | null;
              failed_code?: string | null;
            };
          };
        };
      };
    };
    const inner = json.data?.attributes?.data;
    if (!inner) return null;
    const metadata: Record<string, string> = {};
    for (const [k, v] of Object.entries(inner.attributes?.metadata ?? {})) if (typeof v === "string") metadata[k] = v;
    const reason =
      inner.attributes?.failed_message ?? inner.attributes?.last_payment_error?.failed_message ?? inner.attributes?.failed_code ?? null;
    return { paymentId: typeof inner.id === "string" ? inner.id : null, metadata, reason: reason ? String(reason).slice(0, 200) : null };
  } catch {
    return null;
  }
}

// -----------------------------------------------------------------------------
// 035: calls made with a CLINIC's own secret key (online video consultation).
// -----------------------------------------------------------------------------

/** Patients paying a clinic: whatever the clinic's PayMongo account has switched on. */
export const PATIENT_METHODS = ["card", "gcash", "paymaya", "qrph"];

/** Checks a secret key works (lists webhooks; read-only). */
export async function listWebhooks(secretKey: string, fetcher?: Fetcher): Promise<{ id: string; url: string }[]> {
  const res = await call<{ data: { id: string; attributes: { url: string } }[] }>(secretKey, "GET", "/webhooks", undefined, fetcher);
  return (res.data ?? []).map((w) => ({ id: w.id, url: w.attributes.url }));
}

/** Creates a webhook on the clinic's account; returns its id and signing secret. */
export async function createWebhook(
  secretKey: string,
  url: string,
  events: string[],
  fetcher?: Fetcher,
): Promise<{ id: string; secret: string }> {
  const res = await call<{ data: { id: string; attributes: { secret_key: string } } }>(
    secretKey,
    "POST",
    "/webhooks",
    { data: { attributes: { url, events } } },
    fetcher,
  );
  return { id: res.data.id, secret: res.data.attributes.secret_key };
}

/** Turns a webhook off (used when a clinic disconnects). Best effort. */
export async function disableWebhook(secretKey: string, webhookId: string, fetcher?: Fetcher): Promise<void> {
  await call(secretKey, "POST", `/webhooks/${encodeURIComponent(webhookId)}/disable`, undefined, fetcher);
}

/** Full refund of one payment. */
export async function createRefund(
  secretKey: string,
  input: { paymentId: string; amountPhp: number; notes: string },
  fetcher?: Fetcher,
): Promise<{ id: string; status: string }> {
  const res = await call<{ data: { id: string; attributes: { status: string } } }>(
    secretKey,
    "POST",
    "/refunds",
    {
      data: {
        attributes: {
          amount: Math.round(input.amountPhp * 100),
          payment_id: input.paymentId,
          reason: "others",
          notes: input.notes.slice(0, 200),
        },
      },
    },
    fetcher,
  );
  return { id: res.data.id, status: res.data.attributes.status };
}
