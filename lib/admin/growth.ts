import "server-only";

import type { PlatformAdmin } from "@/lib/admin/auth";
import { careAccount, studioAccount, type BillingAccount } from "@/lib/admin/billing";
import { listClinics } from "@/lib/admin/data";
import { listLeads } from "@/lib/admin/leads";
import { listInvoices } from "@/lib/admin/quotes";
import { createErpAdminClient, isErpConnected } from "@/lib/erp/client";
import { ERP_PLANS, listErpBusinesses, type ErpBusiness } from "@/lib/erp/data";
import { STUDIO_PLANS, getStudioAnalytics, isStudioConnected, listControlStudios } from "@/lib/products/studio";
import { PLANS } from "@/lib/plans";
import { createAdminClient } from "@/lib/supabase/admin";
import { TRIAL_GRACE_DAYS } from "@/lib/trial";
import type { LeadSource, LeadStatus } from "@/types/database";

import type { GrowthAccount, GrowthPayment, GrowthProduct, GrowthState } from "./growth-metrics";
import { getPriceList } from "@/lib/prices";

/**
 * Loads accounts and payments from all three apps for /admin/sales:
 *   Clinic App          this app's own database (clinics, subscription_payments 024,
 *                       paid sales_invoices, audit_logs suspensions, sales_leads)
 *   Photo Studio App    velty-studio signed platform API (/studios, /analytics)
 *   Business Mgmt App   ERP Supabase (admin_list_businesses, subscription_payments 0101)
 * Read-only. A product that cannot be reached is reported, not fatal.
 */

const DAY_MS = 86_400_000;
const GRACE_MS = TRIAL_GRACE_DAYS * DAY_MS;

export type LeadSourceRow = { source: LeadSource; total: number; last90: number; won: number };
export type LeadStatusRow = { status: LeadStatus; count: number };

export type GrowthData = {
  accounts: GrowthAccount[];
  payments: GrowthPayment[];
  leads: { sources: LeadSourceRow[]; statuses: LeadStatusRow[]; total: number };
  /** Per product: why it is missing or partial. */
  problems: Partial<Record<GrowthProduct, string>>;
};

/** Trial end and lock dates from a trial end timestamp. */
function trialDates(trialEndsAt: string | null | undefined): Pick<GrowthAccount, "trialEndsAt" | "locksAt"> {
  const endsAt = date(trialEndsAt);
  return { trialEndsAt: endsAt, locksAt: endsAt ? new Date(endsAt.getTime() + GRACE_MS) : null };
}

function date(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Clinic App and Photo Studio App share billing.ts's state rules. */
function fromBilling(
  account: BillingAccount,
  hasPaid: boolean,
  paidUntil: Date | null,
  suspendedAt: Date | null,
): Pick<GrowthAccount, "state" | "churnedAt"> {
  let state: GrowthState;
  if (account.state === "trial") state = "trial";
  else if (account.state === "paying") state = "paying";
  else if (account.state === "grace") state = hasPaid ? "overdue" : "trial";
  else state = hasPaid ? "churned" : "trial_ended";
  const churnedAt =
    state === "churned" ? (suspendedAt ?? (paidUntil ? new Date(paidUntil.getTime() + GRACE_MS) : null)) : null;
  return { state, churnedAt };
}

async function loadCare(admin: PlatformAdmin, now: Date, out: GrowthData): Promise<void> {
  const prices = await getPriceList();
  const demo = admin.mode === "demo";
  const db = demo ? null : createAdminClient();
  const [clinics, invoices, leads, payments, suspensions] = await Promise.all([
    listClinics(admin, now),
    listInvoices(admin),
    listLeads(admin).catch(() => []),
    db
      ? db.from("subscription_payments").select("clinic_id, provider, cycle, amount_php, paid_at").eq("status", "paid").limit(5000)
      : Promise.resolve({ data: [], error: null }),
    db
      ? db
          .from("audit_logs")
          .select("clinic_id, action, created_at")
          .in("action", ["subscription.lapsed_suspended", "admin.clinic_suspended"])
          .order("created_at", { ascending: false })
          .limit(5000)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (payments.error) out.problems.care = `Payments could not load: ${payments.error.message}`;

  for (const row of payments.data ?? []) {
    const paidAt = date(row.paid_at);
    if (!paidAt) continue;
    out.payments.push({
      product: "care",
      accountId: row.clinic_id,
      amountPhp: Number(row.amount_php),
      months: row.cycle === "annual" ? 12 : 1,
      paidAt,
      kind: row.provider === "paymongo" ? "online" : "manual",
    });
  }
  for (const invoice of invoices) {
    const paidAt = date(invoice.paid_at);
    if (invoice.kind !== "invoice" || invoice.status !== "paid" || !paidAt || !invoice.clinic_id) continue;
    out.payments.push({ product: "care", accountId: invoice.clinic_id, amountPhp: invoice.total_php, months: 1, paidAt, kind: "invoice" });
  }

  const paidClinics = new Set(out.payments.filter((p) => p.product === "care").map((p) => p.accountId));
  const lastSuspended = new Map<string, Date>();
  for (const row of suspensions.data ?? []) {
    const at = date(row.created_at);
    if (at && !lastSuspended.has(row.clinic_id)) lastSuspended.set(row.clinic_id, at);
  }
  const trialSignups = new Set(leads.filter((l) => l.source === "trial" && l.converted_clinic_id).map((l) => l.converted_clinic_id!));

  for (const clinic of clinics) {
    const billing = careAccount(clinic, now, [], prices);
    const fromTrial = trialSignups.has(clinic.id) || clinic.status === "trial";
    // A clinic VELTY set up as active (no trial, no payment yet) counts as paying at list price.
    const hasPaid = paidClinics.has(clinic.id) || Boolean(clinic.paid_until) || (!fromTrial && clinic.status !== "trial");
    out.accounts.push({
      product: "care",
      id: clinic.id,
      name: clinic.name,
      href: `/admin/clinics/${clinic.id}`,
      createdAt: date(clinic.created_at) ?? now,
      fromTrial,
      source: trialSignups.has(clinic.id) ? "website_trial" : "added_by_velty",
      listMonthlyPhp: billing.monthlyPhp,
      plan: PLANS[clinic.plan_tier]?.name ?? clinic.plan_tier,
      ...trialDates(clinic.status === "trial" ? clinic.trial_ends_at : null),
      ...fromBilling(billing, hasPaid, date(clinic.paid_until), lastSuspended.get(clinic.id) ?? null),
    });
  }

  // Lead sources (sales_leads: website form, free-trial sign-up, added by staff).
  const since = now.getTime() - 90 * DAY_MS;
  const sources = new Map<LeadSource, LeadSourceRow>();
  const statuses = new Map<LeadStatus, number>();
  for (const lead of leads) {
    const row = sources.get(lead.source) ?? { source: lead.source, total: 0, last90: 0, won: 0 };
    row.total += 1;
    if (new Date(lead.created_at).getTime() >= since) row.last90 += 1;
    if (lead.status === "won" || lead.converted_clinic_id) row.won += 1;
    sources.set(lead.source, row);
    statuses.set(lead.status, (statuses.get(lead.status) ?? 0) + 1);
  }
  out.leads = {
    sources: [...sources.values()].sort((a, b) => b.total - a.total),
    statuses: [...statuses.entries()].map(([status, count]) => ({ status, count })),
    total: leads.length,
  };
}

async function loadStudio(admin: PlatformAdmin, now: Date, out: GrowthData): Promise<void> {
  const prices = await getPriceList();
  if (!isStudioConnected()) {
    out.problems.studio = "not connected yet (VELTY_PLATFORM_SECRET is not set).";
    return;
  }
  const [studios, analytics] = await Promise.all([listControlStudios(admin), getStudioAnalytics(admin)]);
  if (!studios.ok) {
    out.problems.studio = studios.message;
    return;
  }
  const paid = new Set<string>();
  const lastSuspended = new Map<string, Date>();
  if (analytics.ok) {
    for (const row of analytics.data.payments) {
      const paidAt = date(row.paid_at);
      if (!paidAt) continue;
      paid.add(row.studio_id);
      out.payments.push({
        product: "studio",
        accountId: row.studio_id,
        amountPhp: Number(row.amount_php),
        months: row.cycle === "annual" ? 12 : 1,
        paidAt,
        kind: row.provider === "paymongo" ? "online" : "manual",
      });
    }
    for (const row of analytics.data.suspensions) {
      const at = date(row.at);
      if (at && !lastSuspended.has(row.studio_id)) lastSuspended.set(row.studio_id, at);
    }
  } else {
    out.problems.studio = "payments and suspensions need the Photo Studio App update (velty-studio platform /analytics). Accounts, trials and MRR at list price still show.";
  }
  for (const studio of studios.data) {
    const billing = studioAccount(studio, now, prices);
    const fromTrial = studio.signup_source === "self" || Boolean(studio.trial_ends_at);
    // Before 020, "Mark paid" cleared the trial without a payment row: no trial date means it paid.
    const hasPaid = paid.has(studio.id) || Boolean(studio.paid_until) || !studio.trial_ends_at;
    out.accounts.push({
      product: "studio",
      id: studio.id,
      name: studio.name,
      href: `/admin/studios/${studio.id}`,
      createdAt: date(studio.created_at) ?? now,
      fromTrial,
      source: studio.signup_source === "self" ? "website_trial" : "added_by_velty",
      listMonthlyPhp: billing.monthlyPhp,
      plan: STUDIO_PLANS[studio.plan_tier]?.name ?? studio.plan_tier,
      ...trialDates(studio.trial_ends_at),
      ...fromBilling(billing, hasPaid, date(studio.paid_until), lastSuspended.get(studio.id) ?? null),
    });
  }
}

function erpState(b: ErpBusiness, hasPaid: boolean): GrowthState {
  if (b.access === "trial") return "trial";
  // Active without a payment = VELTY turned it on by hand: counted as paying at list price.
  if (b.access === "active") return "paying";
  if (b.access === "grace") return hasPaid ? "overdue" : "trial";
  return hasPaid ? "churned" : "trial_ended";
}

async function loadErp(admin: PlatformAdmin, now: Date, out: GrowthData): Promise<void> {
  const prices = await getPriceList();
  if (admin.mode === "demo") return;
  if (!isErpConnected()) {
    out.problems.erp = "not connected yet (ERP_SUPABASE_* or INVENTORY_SUPABASE_* is not set).";
    return;
  }
  const [list, payments] = await Promise.all([
    listErpBusinesses(admin),
    createErpAdminClient().from("subscription_payments").select("company_id, amount, months, created_at").limit(5000),
  ]);
  if (!list.ok) {
    out.problems.erp = list.message;
    return;
  }
  if (payments.error) out.problems.erp = `Payments could not load: ${payments.error.message}`;
  const paid = new Set<string>();
  for (const row of payments.data ?? []) {
    const paidAt = date(row.created_at);
    if (!paidAt) continue;
    paid.add(row.company_id);
    out.payments.push({
      product: "erp",
      accountId: row.company_id,
      amountPhp: Number(row.amount),
      months: Math.max(1, Number(row.months) || 1),
      paidAt,
      kind: "manual",
    });
  }
  for (const b of list.data) {
    if (b.legacy) continue; // Jefferson's own business on the old database, not a customer
    const hasPaid = paid.has(b.id) || Boolean(b.paidUntil) || b.access === "active";
    const state = erpState(b, hasPaid);
    const paidUntil = date(b.paidUntil);
    const plan = ERP_PLANS[b.plan];
    const price = prices.erp[b.plan];
    out.accounts.push({
      product: "erp",
      id: b.id,
      name: b.name,
      href: `/admin/erp/${b.id}`,
      createdAt: date(b.createdAt) ?? now,
      fromTrial: true,
      source: "website_trial",
      listMonthlyPhp: price ? (b.billingCycle === "annual" ? price.annual : price.monthly) : plan ? plan.monthlyPhp : 0,
      plan: plan?.name ?? b.plan,
      ...trialDates(b.trialEndsAt),
      state,
      churnedAt: state === "churned" && paidUntil ? new Date(paidUntil.getTime() + GRACE_MS) : null,
    });
  }
}

export async function loadGrowthData(admin: PlatformAdmin, now: Date): Promise<GrowthData> {
  const out: GrowthData = { accounts: [], payments: [], leads: { sources: [], statuses: [], total: 0 }, problems: {} };
  const guard = (product: GrowthProduct, work: Promise<void>) =>
    work.catch((error: unknown) => {
      out.problems[product] = error instanceof Error ? error.message : "Could not load.";
    });
  await Promise.all([guard("care", loadCare(admin, now, out)), guard("studio", loadStudio(admin, now, out)), guard("erp", loadErp(admin, now, out))]);
  return out;
}
