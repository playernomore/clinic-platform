import "server-only";

import { ADDONS, upgradeName } from "@/lib/plans";
import { sendEmail } from "@/lib/notify/email";
import {
  CHECKOUT_PAID_EVENT,
  PAYMENT_FAILED_EVENT,
  PayMongoError,
  createCheckoutSession,
  getCheckoutSession,
  parseEvent,
  parseFailedPayment,
  paymongoConfigured,
  paymongoMethods,
  paymongoSecretKey,
  verifySignature,
} from "@/lib/payments/paymongo";
import { packageDefaults } from "@/lib/settings/limits";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import type { BillingCycle, BillingEmailKind, ClinicRow, Json, SubscriptionPaymentRow } from "@/types/database";
import { renderEmail, type EmailContent } from "./email-template";
import { paymentFailedEmail, receiptEmail } from "./emails";
import { subscriptionQuote, type AddonCharge, type LineItem } from "./rules";
import { addonPrice, getPriceList } from "@/lib/prices";

/**
 * VELTY Care subscription payments (024): quotes, PayMongo checkout, the
 * webhook, payments VELTY records by hand, receipts and the email log.
 * Everything here runs with the service role, after the caller has checked
 * who is asking (owner page, Control Panel admin, signed webhook, cron).
 */

export function appUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "https://care.veltysolutions.com").replace(/\/+$/, "");
}

export function onlinePaymentsReady(): boolean {
  return isSupabaseConfigured() && paymongoConfigured();
}

export type ClinicForBilling = Pick<ClinicRow, "id" | "name" | "plan_tier" | "status" | "trial_ends_at" | "paid_until" | "billing_cycle" | "reports_addon_enabled" | "billing_addon_enabled">;

const CLINIC_COLUMNS =
  "id, name, plan_tier, status, trial_ends_at, paid_until, billing_cycle, reports_addon_enabled, billing_addon_enabled";

export async function loadClinic(clinicId: string): Promise<ClinicForBilling | null> {
  const { data } = await createAdminClient().from("clinics").select(CLINIC_COLUMNS).eq("id", clinicId).maybeSingle();
  return (data as ClinicForBilling | null) ?? null;
}

/** Monthly add-ons the clinic pays on top of its package. */
export async function clinicAddonCharges(clinic: Pick<ClinicRow, "id" | "reports_addon_enabled" | "billing_addon_enabled">): Promise<AddonCharge[]> {
  const charges: AddonCharge[] = [];
  const [reportsPrice, billingPrice] = await Promise.all([addonPrice("reports"), addonPrice("billing")]);
  if (clinic.reports_addon_enabled) charges.push({ name: ADDONS.reports.name, monthly_php: reportsPrice ?? ADDONS.reports.monthlyPricePhp });
  if (clinic.billing_addon_enabled) charges.push({ name: ADDONS.billing.name, monthly_php: billingPrice ?? ADDONS.billing.monthlyPricePhp });
  const { data } = await createAdminClient().from("clinic_addons").select("code, quantity, monthly_price_php").eq("clinic_id", clinic.id);
  for (const row of data ?? []) {
    // 032: Reports and Billing bought in the app also have a clinic_addons row; the flags above already bill them.
    if (row.code === "addon_reports" || row.code === "addon_billing") continue;
    const monthly = Number(row.monthly_price_php) * Math.max(1, Number(row.quantity) || 1);
    if (monthly > 0) charges.push({ name: `${upgradeName(row.code)}${row.quantity > 1 ? ` × ${row.quantity}` : ""}`, monthly_php: monthly });
  }
  return charges;
}

export async function quoteFor(clinic: ClinicForBilling, cycle: BillingCycle): Promise<{ items: LineItem[]; total: number }> {
  const [addons, prices] = await Promise.all([clinicAddonCharges(clinic), getPriceList()]);
  return subscriptionQuote(clinic.plan_tier, cycle, addons, prices.care[clinic.plan_tier]);
}

/** Active owners' email addresses (bills and lifecycle emails go to them). */
export async function ownerEmails(clinicId: string): Promise<string[]> {
  const db = createAdminClient();
  const { data: rows } = await db.from("clinic_members").select("user_id").eq("clinic_id", clinicId).eq("role", "owner").eq("is_active", true);
  const emails = await Promise.all(
    (rows ?? []).map(async (row) => (await db.auth.admin.getUserById(row.user_id)).data.user?.email ?? null),
  );
  return [...new Set(emails.filter((e): e is string => !!e))];
}

export async function listPayments(clinicId: string, limit = 50): Promise<SubscriptionPaymentRow[]> {
  const { data } = await createAdminClient()
    .from("subscription_payments")
    .select("*")
    .eq("clinic_id", clinicId)
    .order("created_at", { ascending: false })
    .limit(limit);
  return (data ?? []) as SubscriptionPaymentRow[];
}

export async function getPayment(paymentId: string): Promise<SubscriptionPaymentRow | null> {
  const { data } = await createAdminClient().from("subscription_payments").select("*").eq("id", paymentId).maybeSingle();
  return (data as SubscriptionPaymentRow | null) ?? null;
}

// -----------------------------------------------------------------------------
// Checkout
// -----------------------------------------------------------------------------

export type CheckoutResult = { ok: true; url: string } | { ok: false; message: string };

export async function startSubscriptionCheckout(clinicId: string, cycle: BillingCycle, ownerEmail: string | null): Promise<CheckoutResult> {
  if (!onlinePaymentsReady()) return { ok: false, message: "Online payment isn't switched on yet. Please contact VELTY to pay by GCash or bank transfer." };
  const clinic = await loadClinic(clinicId);
  if (!clinic) return { ok: false, message: "Clinic not found." };
  const quote = await quoteFor(clinic, cycle);
  const db = createAdminClient();

  const { data: row, error } = await db
    .from("subscription_payments")
    .insert({
      clinic_id: clinic.id,
      provider: "paymongo",
      plan_tier: clinic.plan_tier,
      cycle,
      amount_php: quote.total,
      line_items: quote.items as unknown as Json,
      bill_to_email: ownerEmail,
    })
    .select("id")
    .single();
  if (error || !row) return { ok: false, message: "The payment could not be started. Please try again." };

  try {
    const session = await createCheckoutSession(paymongoSecretKey(), {
      amountPhp: quote.total,
      name: `VELTY Care subscription (${cycle === "annual" ? "12 months" : "1 month"})`,
      description: `${clinic.name}: ${quote.items.map((i) => i.label).join("; ")}`.slice(0, 250),
      reference: row.id,
      methods: paymongoMethods(),
      successUrl: `${appUrl()}/app/subscription?paid=${row.id}`,
      cancelUrl: `${appUrl()}/app/subscription?cancelled=1`,
      email: ownerEmail,
      metadata: { velty_payment_id: row.id, clinic_id: clinic.id, product: "care" },
    });
    await db.from("subscription_payments").update({ checkout_session_id: session.id, checkout_url: session.url }).eq("id", row.id);
    return { ok: true, url: session.url };
  } catch (err) {
    const code = err instanceof PayMongoError ? err.code : "network";
    console.error("subscription checkout failed:", code);
    await db.from("subscription_payments").update({ status: "cancelled", failure_reason: `checkout_${code}`.slice(0, 200) }).eq("id", row.id);
    return { ok: false, message: "PayMongo didn't accept the payment request. Please try again in a few minutes." };
  }
}

// -----------------------------------------------------------------------------
// Applying a payment (webhook or Control Panel)
// -----------------------------------------------------------------------------

export async function applyPayment(paymentId: string, paidAt: Date, providerPaymentId: string | null, method: string | null): Promise<SubscriptionPaymentRow> {
  const db = createAdminClient();
  const before = await getPayment(paymentId);
  if (!before) throw new Error("not_found");
  const clinic = await loadClinic(before.clinic_id);
  const { data, error } = await db.rpc("apply_subscription_payment", {
    p_payment_id: paymentId,
    p_paid_at: paidAt.toISOString(),
    p_provider_payment_id: providerPaymentId,
    p_method: method,
  });
  if (error || !data) throw new Error(`apply_failed:${error?.code ?? "none"}`);
  const paid = data as SubscriptionPaymentRow;
  // A trial runs on 1 GB: the first payment gives the package's full limits (as "Convert to paid" does).
  if (before.status !== "paid" && clinic?.status === "trial") {
    const defaults = packageDefaults(clinic.plan_tier);
    const limits = {
      max_doctors: defaults.max_doctors,
      max_staff: defaults.max_staff,
      storage_quota_bytes: defaults.storage_quota_bytes,
      drive_sync_enabled: defaults.drive_sync_enabled,
    };
    await db.from("clinics").update(limits).eq("id", clinic.id);
  }
  return paid;
}

/** Emails the receipt to the clinic's owners once; safe to call again. */
export async function sendReceipt(paymentId: string): Promise<void> {
  const payment = await getPayment(paymentId);
  if (!payment || payment.status !== "paid" || payment.receipt_emailed_at || !payment.receipt_number) return;
  const clinic = await loadClinic(payment.clinic_id);
  if (!clinic) return;
  const content = receiptEmail(
    {
      receiptNumber: payment.receipt_number,
      clinicName: clinic.name,
      billTo: payment.bill_to_email,
      paidAt: new Date(payment.paid_at ?? payment.created_at),
      method: payment.method,
      reference: payment.reference,
      cycle: payment.cycle,
      periodStart: new Date(payment.period_start ?? payment.paid_at ?? payment.created_at),
      periodEnd: new Date(payment.period_end ?? payment.created_at),
      items: lineItems(payment),
      total: Number(payment.amount_php),
    },
    appUrl(),
    payment.id,
  );
  const sent = await sendBillingEmail(clinic.id, "receipt", payment.id, content, payment.bill_to_email);
  if (sent) await createAdminClient().from("subscription_payments").update({ receipt_emailed_at: new Date().toISOString() }).eq("id", payment.id);
}

export function lineItems(payment: Pick<SubscriptionPaymentRow, "line_items" | "amount_php">): LineItem[] {
  const raw = Array.isArray(payment.line_items) ? payment.line_items : [];
  const items = raw
    .map((item) => (item && typeof item === "object" && !Array.isArray(item) ? item : null))
    .filter((item): item is Record<string, Json | undefined> => !!item && typeof item.label === "string")
    .map((item) => ({ label: String(item.label), amount_php: Number(item.amount_php) || 0 }));
  return items.length ? items : [{ label: "VELTY Care subscription", amount_php: Number(payment.amount_php) }];
}

// -----------------------------------------------------------------------------
// PayMongo webhook
// -----------------------------------------------------------------------------

export type WebhookOutcome = { status: number; body: string };

export async function handlePayMongoWebhook(rawBody: string, signature: string | null): Promise<WebhookOutcome> {
  const secret = process.env.PAYMONGO_WEBHOOK_SECRET;
  if (!secret || !isSupabaseConfigured()) return { status: 503, body: "not_configured" };
  const event = parseEvent(rawBody);
  if (!event) return { status: 400, body: "bad_event" };
  if (!verifySignature(signature, rawBody, secret, event.livemode)) return { status: 401, body: "bad_signature" };

  if (event.type === CHECKOUT_PAID_EVENT && event.sessionId) return handlePaidSession(event.sessionId);
  if (event.type === PAYMENT_FAILED_EVENT) return handleFailed(rawBody);
  return { status: 200, body: "ignored" };
}

async function handlePaidSession(sessionId: string): Promise<WebhookOutcome> {
  const db = createAdminClient();
  const { data: row } = await db.from("subscription_payments").select("*").eq("checkout_session_id", sessionId).maybeSingle();
  if (!row) {
    // 034: an add-on cart paid by card. Imported here to keep the modules free of a cycle.
    const { applyPaidAddonSession } = await import("@/lib/upgrades/card-checkout");
    const addon = await applyPaidAddonSession(sessionId);
    // Not ours (e.g. a test event): acknowledge so PayMongo stops retrying.
    return { status: 200, body: addon ?? "unknown_session" };
  }
  if (row.status === "paid") return { status: 200, body: "already_paid" };

  // Read the session back from PayMongo: the source of truth for what was paid.
  const session = await getCheckoutSession(paymongoSecretKey(), sessionId);
  const paid = session.payments.filter((p) => p.status === "paid");
  const total = paid.reduce((sum, p) => sum + p.amountPhp, 0);
  if (!paid.length || total + 0.005 < Number(row.amount_php)) return { status: 200, body: "not_paid" };

  const applied = await applyPayment(row.id, new Date(), paid[0].id, paid[0].method ?? session.methodUsed);
  await sendReceipt(applied.id).catch((err) => console.error("receipt email failed:", err instanceof Error ? err.message : "unknown"));
  // VELTY Admin records the card payment as paid and moves its paid period (its 0020).
  const { reportSubscriptionCardPayment } = await import("./card-report");
  await reportSubscriptionCardPayment(applied).catch(() => undefined);
  return { status: 200, body: "applied" };
}

async function handleFailed(rawBody: string): Promise<WebhookOutcome> {
  const failed = parseFailedPayment(rawBody);
  const paymentId = failed?.metadata.velty_payment_id;
  if (!failed || !paymentId || !/^[0-9a-f-]{36}$/i.test(paymentId)) return { status: 200, body: "ignored" };
  const row = await getPayment(paymentId);
  if (!row || row.status !== "pending") return { status: 200, body: "ignored" };
  // The checkout stays open: the owner can try another method, so the row stays pending.
  await createAdminClient().from("subscription_payments").update({ failure_reason: failed.reason ?? "failed" }).eq("id", row.id);
  const clinic = await loadClinic(row.clinic_id);
  if (clinic) {
    await sendBillingEmail(
      clinic.id,
      "payment_failed",
      failed.paymentId ?? row.id,
      paymentFailedEmail(clinic, Number(row.amount_php), failed.reason, appUrl()),
      row.bill_to_email,
    );
  }
  return { status: 200, body: "failure_noted" };
}

// -----------------------------------------------------------------------------
// Payments VELTY records by hand (GCash, bank transfer, cash) in the Control Panel
// -----------------------------------------------------------------------------

export type ManualPaymentInput = {
  clinicId: string;
  cycle: BillingCycle;
  amountPhp: number;
  method: string;
  reference: string | null;
  note: string | null;
  paidAt: Date;
  recordedBy: string;
  emailReceipt: boolean;
};

export async function recordManualPayment(input: ManualPaymentInput): Promise<{ ok: true; payment: SubscriptionPaymentRow } | { ok: false; message: string }> {
  const clinic = await loadClinic(input.clinicId);
  if (!clinic) return { ok: false, message: "Clinic not found." };
  const quote = await quoteFor(clinic, input.cycle);
  // A custom amount (e.g. the second-app discount) gets one line saying so.
  const items: LineItem[] =
    Math.abs(quote.total - input.amountPhp) < 0.005
      ? quote.items
      : [...quote.items, { label: "Adjustment (discount or agreed price)", amount_php: Math.round((input.amountPhp - quote.total) * 100) / 100 }];
  const owners = await ownerEmails(clinic.id);
  const { data: row, error } = await createAdminClient()
    .from("subscription_payments")
    .insert({
      clinic_id: clinic.id,
      provider: "manual",
      plan_tier: clinic.plan_tier,
      cycle: input.cycle,
      amount_php: input.amountPhp,
      line_items: items as unknown as Json,
      method: input.method,
      reference: input.reference,
      note: input.note,
      recorded_by: input.recordedBy,
      bill_to_email: owners[0] ?? null,
    })
    .select("id")
    .single();
  if (error || !row) return { ok: false, message: "The payment could not be saved." };
  try {
    const payment = await applyPayment(row.id, input.paidAt, null, input.method);
    if (input.emailReceipt) await sendReceipt(payment.id).catch(() => undefined);
    return { ok: true, payment };
  } catch {
    return { ok: false, message: "The payment was saved but the paid period could not be updated. Check the clinic and try again." };
  }
}

// -----------------------------------------------------------------------------
// Billing emails, each sent at most once per (clinic, kind, period)
// -----------------------------------------------------------------------------

export function billingEmailConfigured(): boolean {
  return !!process.env.RESEND_API_KEY && !!(process.env.BILLING_EMAIL_FROM || process.env.BOOKING_EMAIL_FROM);
}

/**
 * Claims the (clinic, kind, period) slot, then sends to the owners (or `to`).
 * Returns true when sent. A slot that is already taken is never sent again.
 */
export async function sendBillingEmail(
  clinicId: string,
  kind: BillingEmailKind,
  periodKey: string,
  content: EmailContent,
  to?: string | null,
): Promise<boolean> {
  const db = createAdminClient();
  const { data: claimed } = await db
    .from("billing_email_log")
    .upsert({ clinic_id: clinicId, kind, period_key: periodKey.slice(0, 80), status: "skipped" }, { onConflict: "clinic_id,kind,period_key", ignoreDuplicates: true })
    .select("id");
  const slot = claimed?.[0]?.id;
  if (!slot) return false;

  const recipients = [...new Set([...(to ? [to] : []), ...(await ownerEmails(clinicId))])].slice(0, 5);
  if (!recipients.length) {
    await db.from("billing_email_log").update({ status: "skipped", error_code: "no_owner" }).eq("id", slot);
    return false;
  }
  if (!billingEmailConfigured()) {
    // Free the slot: it goes out on a later run once Resend is set up (while it still applies).
    await db.from("billing_email_log").delete().eq("id", slot);
    return false;
  }
  const { subject, html, text } = renderEmail(content);
  const from = process.env.BILLING_EMAIL_FROM || process.env.BOOKING_EMAIL_FROM;
  let ok = true;
  let errorCode: string | null = null;
  for (const recipient of recipients) {
    const result = await sendEmail({ to: recipient, subject, html, text, replyTo: process.env.BILLING_REPLY_TO ?? null, from });
    if (result.status !== "sent") [ok, errorCode] = [false, result.errorCode ?? "failed"];
  }
  // A failed send frees the slot, so the next daily run (or "Resend receipt") tries again.
  if (ok) await db.from("billing_email_log").update({ status: "sent", error_code: null }).eq("id", slot);
  else {
    console.error("billing email failed:", kind, errorCode);
    await db.from("billing_email_log").delete().eq("id", slot);
  }
  return ok;
}
