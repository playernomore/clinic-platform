import "server-only";

import type { PlatformAdmin } from "@/lib/admin/auth";
import { createErpAdminClient, isErpConnected } from "@/lib/erp/client";

/**
 * VELTY ERP businesses for the Control Panel, through the service-role
 * functions in velty-ims migration 0101 (admin_list_businesses,
 * admin_record_payment, admin_update_business). Trial and grace follow the
 * same rule as the other apps: 14 days free, 7 days of grace, then read-only.
 */

export const ERP_APP_URL = "https://business.veltysolutions.com";

export type ErpPlan = "starter" | "growth" | "scale";
export type ErpAccess = "trial" | "grace" | "active" | "suspended" | "closed";

export const ERP_PLANS: Record<ErpPlan, { name: string; users: number; monthlyPhp: number; annualMonthlyPhp: number }> = {
  starter: { name: "Starter", users: 3, monthlyPhp: 1490, annualMonthlyPhp: 1265 },
  growth: { name: "Growth", users: 10, monthlyPhp: 3490, annualMonthlyPhp: 2965 },
  scale: { name: "Scale", users: 25, monthlyPhp: 7490, annualMonthlyPhp: 6365 },
};

export function isErpPlan(value: unknown): value is ErpPlan {
  return typeof value === "string" && value in ERP_PLANS;
}

export type ErpBusiness = {
  id: string;
  name: string;
  slug: string | null;
  plan: ErpPlan;
  status: string;
  access: ErpAccess;
  trialEndsAt: string | null;
  paidUntil: string | null;
  billingCycle: "monthly" | "annual" | null;
  legacy: boolean;
  createdAt: string;
  ownerName: string;
  ownerEmail: string | null;
  members: number;
  items: number;
  orders: number;
  lastActivity: string | null;
};

export type ErpPayment = {
  receipt_no: string;
  amount: number;
  billing_cycle: string;
  months: number;
  paid_from: string;
  paid_until: string;
  method: string;
  reference: string;
  recorded_by: string;
  created_at: string;
};

export type ErpEvent = { at: string; by_email: string; action: string; detail: Record<string, unknown> };

export type Result<T> = { ok: true; data: T } | { ok: false; message: string };

const NOT_CONNECTED = "VELTY ERP is not connected. Set ERP_SUPABASE_URL and ERP_SUPABASE_SERVICE_ROLE_KEY.";

function ready(admin: PlatformAdmin): string | null {
  if (admin.mode === "demo") return "The demo Control Panel has no VELTY ERP businesses.";
  return isErpConnected() ? null : NOT_CONNECTED;
}

export async function listErpBusinesses(admin: PlatformAdmin): Promise<Result<ErpBusiness[]>> {
  const problem = ready(admin);
  if (problem) return { ok: false, message: problem };
  const { data, error } = await createErpAdminClient().rpc("admin_list_businesses");
  if (error) return { ok: false, message: error.message };
  return { ok: true, data: (data ?? []) as ErpBusiness[] };
}

export async function getErpBusiness(
  admin: PlatformAdmin,
  id: string,
): Promise<Result<{ business: ErpBusiness; payments: ErpPayment[]; events: ErpEvent[] } | null>> {
  const list = await listErpBusinesses(admin);
  if (!list.ok) return list;
  const business = list.data.find((b) => b.id === id);
  if (!business) return { ok: true, data: null };
  const db = createErpAdminClient();
  const [payments, events] = await Promise.all([
    db.from("subscription_payments").select("receipt_no, amount, billing_cycle, months, paid_from, paid_until, method, reference, recorded_by, created_at")
      .eq("company_id", id).order("created_at", { ascending: false }).limit(50),
    db.from("company_events").select("at, by_email, action, detail").eq("company_id", id).order("at", { ascending: false }).limit(50),
  ]);
  if (payments.error) return { ok: false, message: payments.error.message };
  if (events.error) return { ok: false, message: events.error.message };
  return { ok: true, data: { business, payments: (payments.data ?? []) as ErpPayment[], events: (events.data ?? []) as ErpEvent[] } };
}

export async function recordErpPayment(
  admin: PlatformAdmin,
  input: { id: string; amount: number; cycle: "monthly" | "annual"; months: number; method: string; reference: string },
): Promise<Result<{ receipt: string; paidUntil: string }>> {
  const problem = ready(admin);
  if (problem) return { ok: false, message: problem };
  const { data, error } = await createErpAdminClient().rpc("admin_record_payment", {
    p_company: input.id,
    p_amount: input.amount,
    p_cycle: input.cycle,
    p_months: input.months,
    p_method: input.method,
    p_reference: input.reference,
    p_by: admin.email ?? admin.userId,
  });
  if (error) return { ok: false, message: error.message };
  return { ok: true, data: data as { receipt: string; paidUntil: string } };
}

export async function updateErpBusiness(
  admin: PlatformAdmin,
  input: { id: string; plan?: ErpPlan | null; status?: "active" | "suspended" | null; extendTrialDays?: number | null },
): Promise<Result<null>> {
  const problem = ready(admin);
  if (problem) return { ok: false, message: problem };
  const { error } = await createErpAdminClient().rpc("admin_update_business", {
    p_company: input.id,
    p_plan: input.plan ?? null,
    p_status: input.status ?? null,
    p_extend_trial_days: input.extendTrialDays ?? null,
    p_by: admin.email ?? admin.userId,
  });
  return error ? { ok: false, message: error.message } : { ok: true, data: null };
}

export const ACCESS_LABEL: Record<ErpAccess, { label: string; tone: "ok" | "warn" | "bad" | "muted" }> = {
  active: { label: "Paying", tone: "ok" },
  trial: { label: "Free trial", tone: "muted" },
  grace: { label: "Grace", tone: "warn" },
  suspended: { label: "Read-only", tone: "bad" },
  closed: { label: "Closed", tone: "muted" },
};

/** What it pays a month on its plan and cycle (paying businesses only). */
export function erpMonthlyFee(b: ErpBusiness): number {
  if (b.legacy || b.access !== "active" || !b.paidUntil) return 0;
  const plan = ERP_PLANS[b.plan];
  return b.billingCycle === "annual" ? plan.annualMonthlyPhp : plan.monthlyPhp;
}
