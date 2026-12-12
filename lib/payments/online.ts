import "server-only";

import { hasBillingAddon } from "@/lib/billing/data";
import { logAudit } from "@/lib/staff/audit";
import type { StaffContext } from "@/lib/staff/context";
import { appUrl } from "@/lib/subscription/data";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportOnlinePayments } from "@/lib/velty-core/billing";
import type { BillPaymentLinkRow, ClinicPaymentAccountRow } from "@/types/database";

import {
  MIN_ONLINE_PHP,
  PAID_EVENT,
  clinicWebhookPath,
  disableWebhook,
  ensureWebhook,
  expireCheckout,
  type KeyPair,
  type PatientMethod,
} from "./clinic-paymongo";
import { hasPaymentKeysKey, openSecret, sealSecret } from "./key-vault";
import { PayMongoError, createCheckoutSession, getCheckoutSession, parseEvent, verifySignature } from "./paymongo";

/**
 * Online payments add-on (035). The owner connects the clinic's own PayMongo account once; staff then
 * send patients a "Pay online" link for a visit bill. PayMongo tells us when it is paid (one webhook
 * per clinic, signed with that clinic's own webhook secret), and the bill updates itself.
 */

export type OnlinePaymentsStatus = {
  /** Add-on bought (or switched on by VELTY). */
  addonOn: boolean;
  billingOn: boolean;
  /** This server can keep keys (PAYMENT_KEYS_KEY set) and reach the database. */
  serverReady: boolean;
  account: null | {
    mode: "test" | "live";
    publicKeyEnd: string;
    secretKeyLast4: string;
    methods: string[];
    connectedAt: string;
    lastPaidAt: string | null;
  };
};

export type Result = { ok: true; message: string } | { ok: false; message: string };

function canUse(ctx: StaffContext): boolean {
  return ctx.clinic.has_online_payments && hasBillingAddon(ctx);
}

async function loadAccount(clinicId: string): Promise<ClinicPaymentAccountRow | null> {
  const { data } = await createAdminClient().from("clinic_payment_accounts").select("*").eq("clinic_id", clinicId).maybeSingle();
  return data ?? null;
}

export async function onlinePaymentsStatus(ctx: StaffContext): Promise<OnlinePaymentsStatus> {
  const base = { addonOn: ctx.clinic.has_online_payments, billingOn: hasBillingAddon(ctx) };
  if (ctx.mode === "demo" || !hasPaymentKeysKey()) return { ...base, serverReady: false, account: null };
  const row = await loadAccount(ctx.clinic.id);
  return {
    ...base,
    serverReady: true,
    account: row && {
      mode: row.mode,
      publicKeyEnd: row.public_key.slice(-4),
      secretKeyLast4: row.secret_key_last4,
      methods: row.methods,
      connectedAt: row.connected_at,
      lastPaidAt: row.last_paid_at,
    },
  };
}

function report(clinicId: string, status: "off" | "test" | "live", lastPaidAt?: Date | null): Promise<unknown> {
  return reportOnlinePayments({ clinicId, status, lastPaidAt }).catch(() => false);
}

/** Owner pasted keys: check them with PayMongo, set up the webhook, keep them encrypted. */
export async function connectPayMongo(ctx: StaffContext, keys: KeyPair, methods: PatientMethod[]): Promise<Result> {
  if (ctx.role !== "owner") return { ok: false, message: "Only the clinic owner can connect PayMongo." };
  if (ctx.mode === "demo") return { ok: false, message: "Online payments can't be connected in the demo." };
  if (!canUse(ctx)) return { ok: false, message: "Turn on Billing and Online payments in Add-ons first." };
  if (!hasPaymentKeysKey()) return { ok: false, message: "Online payments are not ready on our side yet. Please contact VELTY support." };
  if (!methods.length) return { ok: false, message: "Pick at least one way for patients to pay." };

  let hook: { id: string; secret: string };
  try {
    hook = await ensureWebhook(keys.secretKey, `${appUrl()}${clinicWebhookPath(ctx.clinic.id)}`);
  } catch (err) {
    if (err instanceof PayMongoError && (err.status === 401 || err.status === 403)) {
      return { ok: false, message: "PayMongo did not accept this secret key. Copy it again from PayMongo (Developers → API keys)." };
    }
    console.error("online payments connect failed:", err instanceof PayMongoError ? err.code : "network");
    return { ok: false, message: "PayMongo could not be reached. Please try again in a minute." };
  }

  const { error } = await createAdminClient()
    .from("clinic_payment_accounts")
    .upsert({
      clinic_id: ctx.clinic.id,
      mode: keys.mode,
      public_key: keys.publicKey,
      secret_key_enc: sealSecret(keys.secretKey),
      secret_key_last4: keys.secretKey.slice(-4),
      webhook_id: hook.id,
      webhook_secret_enc: sealSecret(hook.secret),
      methods,
      connected_by: ctx.userId,
      connected_at: new Date().toISOString(),
    });
  if (error) {
    console.error("online payments save failed:", error.code);
    return { ok: false, message: "Your keys could not be saved. Please try again." };
  }
  await logAudit(ctx, "online_payments.connected", "clinics", ctx.clinic.id, { mode: keys.mode, methods }).catch(() => undefined);
  await report(ctx.clinic.id, keys.mode);
  return {
    ok: true,
    message:
      keys.mode === "test"
        ? "Connected in test mode. Make a test payment from a bill, then come back and paste your live keys."
        : "Connected. Patients can now pay their bills online, straight to your PayMongo account.",
  };
}

/** Owner disconnects: switch the webhook off at PayMongo and wipe the keys. */
export async function disconnectPayMongo(ctx: StaffContext): Promise<Result> {
  if (ctx.role !== "owner") return { ok: false, message: "Only the clinic owner can disconnect PayMongo." };
  if (ctx.mode === "demo") return { ok: false, message: "Nothing to disconnect in the demo." };
  const row = await loadAccount(ctx.clinic.id);
  if (!row) return { ok: true, message: "PayMongo is not connected." };
  try {
    await disableWebhook(openSecret(row.secret_key_enc), row.webhook_id);
  } catch {
    // The keys are wiped either way; a webhook left on only sends events we ignore.
  }
  const { error } = await createAdminClient().from("clinic_payment_accounts").delete().eq("clinic_id", ctx.clinic.id);
  if (error) return { ok: false, message: "Could not disconnect. Please try again." };
  await logAudit(ctx, "online_payments.disconnected", "clinics", ctx.clinic.id, {}).catch(() => undefined);
  await report(ctx.clinic.id, "off");
  return { ok: true, message: "PayMongo disconnected. Your keys were deleted from VELTY Care." };
}

/** The pay links made for one bill, newest first. */
export async function linksForBill(ctx: StaffContext, billId: string): Promise<BillPaymentLinkRow[]> {
  if (ctx.mode === "demo") return [];
  const { data } = await createAdminClient()
    .from("bill_payment_links")
    .select("*")
    .eq("clinic_id", ctx.clinic.id)
    .eq("bill_id", billId)
    .order("created_at", { ascending: false })
    .limit(10);
  return data ?? [];
}

export type PayLinkResult = { ok: true; url: string; amountPhp: number; mode: "test" | "live" } | { ok: false; message: string };

/**
 * A PayMongo Checkout for what the patient still owes on a live bill, on the clinic's own account.
 * An older unpaid link for the same bill is closed so only the newest can be paid.
 */
export async function createPayLink(ctx: StaffContext, billId: string): Promise<PayLinkResult> {
  if (ctx.mode === "demo") return { ok: false, message: "Pay online links can't be made in the demo." };
  if (!canUse(ctx)) return { ok: false, message: "Turn on Online payments in Add-ons first." };
  const admin = createAdminClient();
  const account = await loadAccount(ctx.clinic.id);
  if (!account) return { ok: false, message: "Connect your PayMongo account first (Settings → Online payments)." };

  const { data: bill } = await admin.from("visit_bills").select("*").eq("id", billId).eq("clinic_id", ctx.clinic.id).maybeSingle();
  if (!bill || bill.voided_at) return { ok: false, message: "This bill was not found or was voided." };
  const balance = Math.round((Number(bill.patient_due_php) - Number(bill.paid_php)) * 100) / 100;
  if (balance <= 0) return { ok: false, message: "This bill is already fully paid." };
  if (balance < MIN_ONLINE_PHP) return { ok: false, message: `PayMongo only takes online payments of ₱${MIN_ONLINE_PHP} or more.` };

  const secretKey = openSecret(account.secret_key_enc);
  let session: { id: string; url: string };
  try {
    session = await createCheckoutSession(secretKey, {
      amountPhp: balance,
      name: `${ctx.clinic.name}: visit bill`,
      description: `Payment to ${ctx.clinic.name}${bill.or_number ? ` (OR ${bill.or_number})` : ""}`,
      reference: `VC-${bill.id.slice(0, 8)}`,
      methods: account.methods,
      successUrl: `${appUrl()}/api/payments/thanks?clinic=${encodeURIComponent(ctx.clinic.name.slice(0, 80))}`,
      cancelUrl: `${appUrl()}/api/payments/thanks?cancelled=1`,
      email: null,
      // Only ids: no patient name or health details go to PayMongo.
      metadata: { velty_kind: "visit_bill", clinic_id: ctx.clinic.id, bill_id: bill.id },
    });
  } catch (err) {
    const code = err instanceof PayMongoError ? err.code : "network";
    console.error("pay link failed:", code);
    if (err instanceof PayMongoError && err.status === 401) {
      return { ok: false, message: "PayMongo refused your saved keys. The owner should connect PayMongo again." };
    }
    if (err instanceof PayMongoError && err.status === 400) {
      return { ok: false, message: "PayMongo refused the link. Check that the payment methods you picked are turned on in your PayMongo account." };
    }
    return { ok: false, message: "PayMongo could not be reached. Please try again." };
  }

  const { data: older } = await admin
    .from("bill_payment_links")
    .select("id, checkout_session_id")
    .eq("bill_id", bill.id)
    .eq("status", "open");
  const { error } = await admin.from("bill_payment_links").insert({
    clinic_id: ctx.clinic.id,
    bill_id: bill.id,
    amount_php: balance,
    mode: account.mode,
    checkout_session_id: session.id,
    checkout_url: session.url,
    created_by: ctx.userId,
  });
  if (error) {
    console.error("pay link save failed:", error.code);
    return { ok: false, message: "The link could not be saved. Please try again." };
  }
  for (const link of older ?? []) {
    await admin.from("bill_payment_links").update({ status: "cancelled" }).eq("id", link.id).eq("status", "open");
    await expireCheckout(secretKey, link.checkout_session_id).catch(() => undefined);
  }
  await logAudit(ctx, "billing.pay_link_created", "appointments", bill.appointment_id, { amount_php: balance, mode: account.mode }).catch(
    () => undefined,
  );
  return { ok: true, url: session.url, amountPhp: balance, mode: account.mode };
}

/**
 * PayMongo webhook for one clinic. The signature is checked with that clinic's own webhook secret;
 * then the session is read back from PayMongo with the clinic's key before the bill is marked paid.
 */
export async function handleClinicWebhook(clinicId: string, raw: string, signature: string | null): Promise<{ status: number; body: string }> {
  if (!hasPaymentKeysKey()) return { status: 503, body: "not_configured" };
  const account = await loadAccount(clinicId);
  if (!account) return { status: 200, body: "ignored" };
  if (!verifySignature(signature, raw, openSecret(account.webhook_secret_enc), account.mode === "live")) {
    return { status: 401, body: "bad_signature" };
  }
  const event = parseEvent(raw);
  if (!event || event.type !== PAID_EVENT || !event.sessionId) return { status: 200, body: "ignored" };
  if (event.livemode !== (account.mode === "live")) return { status: 200, body: "ignored" };

  const admin = createAdminClient();
  const { data: link } = await admin
    .from("bill_payment_links")
    .select("*")
    .eq("clinic_id", clinicId)
    .eq("checkout_session_id", event.sessionId)
    .maybeSingle();
  if (!link) return { status: 200, body: "ignored" };
  if (link.status === "paid") return { status: 200, body: "ok" };

  const session = await getCheckoutSession(openSecret(account.secret_key_enc), event.sessionId);
  const paid = session.payments.filter((p) => p.status === "paid");
  const paidPhp = Math.round(paid.reduce((sum, p) => sum + p.amountPhp, 0) * 100) / 100;
  if (!paid.length || paidPhp <= 0) return { status: 202, body: "not_paid_yet" };

  const { error } = await admin.rpc("record_online_bill_payment", {
    p_checkout_session_id: event.sessionId,
    p_payment_id: paid[0].id,
    p_paid_php: paidPhp,
  });
  if (error) throw new Error(`record_online_bill_payment: ${error.code}`);
  await report(clinicId, account.mode, new Date());
  return { status: 200, body: "ok" };
}
