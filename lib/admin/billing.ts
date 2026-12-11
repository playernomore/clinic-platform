import "server-only";

import type { PlatformAdmin } from "@/lib/admin/auth";
import { listClinics, type AdminClinic } from "@/lib/admin/data";
import { listInvoices, type InvoiceWithTotal } from "@/lib/admin/quotes";
import { inventorySource, listStores } from "@/lib/inventory/data";
import { INVENTORY_SHOWN } from "@/lib/admin/products";
import { inventoryPlanLabel, storeMonthlyFee } from "@/lib/inventory/plans";
import { ADDONS, PLANS } from "@/lib/plans";
import type { PlanTier } from "@/types/database";
import { STUDIO_PLANS, isStudioConnected, listControlStudios, type ControlStudio } from "@/lib/products/studio";
import { TRIAL_GRACE_DAYS, trialInfo } from "@/lib/trial";
import { getPriceList, type PriceList } from "@/lib/prices";

/**
 * Billing across every VELTY app, for the Control Panel's /admin/billing.
 * Read-only: fees come from each app's package and add-ons at launch prices,
 * invoices from VELTY Care's quotes/invoices (sales_invoices, 014).
 */

export type BillingProduct = "care" | "studio" | "inventory";

export type BillingState = "paying" | "trial" | "grace" | "locked" | "suspended";

export type BillingAccount = {
  product: BillingProduct;
  id: string;
  name: string;
  address: string;
  href: string;
  packageName: string;
  addons: string[];
  /** What the account pays (or will pay once it converts) per month, in pesos. */
  monthlyPhp: number;
  state: BillingState;
  /** Trial or grace: when the current period ends. */
  periodEndsAt: Date | null;
  lastInvoice: InvoiceWithTotal | null;
};

export type BillingOverview = {
  accounts: BillingAccount[];
  unpaid: InvoiceWithTotal[];
  paidThisMonth: InvoiceWithTotal[];
  studioError: string | null;
  inventoryConnected: boolean;
};

const DAY_MS = 86_400_000;

/** Reports and Billing add-ons cost the same in VELTY Care and VELTYStudio (launch prices). */
function addonFees(
  tier: string,
  row: { reports_addon_enabled: boolean; billing_addon_enabled: boolean },
): { names: string[]; php: number } {
  const names: string[] = [];
  let php = 0;
  for (const key of ["reports", "billing"] as const) {
    const enabled = key === "reports" ? row.reports_addon_enabled : row.billing_addon_enabled;
    if (!enabled || ADDONS[key].includedIn.includes(tier as PlanTier)) continue;
    names.push(ADDONS[key].name);
    php += ADDONS[key].monthlyPricePhp;
  }
  return { names, php };
}

export function careAccount(clinic: AdminClinic, now: Date, invoices: InvoiceWithTotal[], prices?: PriceList): BillingAccount {
  const addons = addonFees(clinic.plan_tier, clinic);
  const info = trialInfo(clinic, now);
  let state: BillingState = clinic.status === "suspended" ? "suspended" : "paying";
  let periodEndsAt: Date | null = null;
  if (info.state === "running") [state, periodEndsAt] = ["trial", info.endsAt];
  if (info.state === "grace") [state, periodEndsAt] = ["grace", info.locksAt];
  if (info.state === "ended") state = "locked";
  // 024: a paid period that has ended is in its 7-day grace until the cron suspends it.
  if (state === "paying" && clinic.paid_until) {
    const paidUntil = new Date(clinic.paid_until);
    if (paidUntil > now) periodEndsAt = paidUntil;
    else [state, periodEndsAt] = ["grace", new Date(paidUntil.getTime() + TRIAL_GRACE_DAYS * DAY_MS)];
  }
  return {
    product: "care",
    id: clinic.id,
    name: clinic.name,
    address: clinic.custom_domain ?? clinic.slug,
    href: `/admin/clinics/${clinic.id}`,
    packageName: `${clinic.plan_tier} · ${PLANS[clinic.plan_tier].name}`,
    addons: addons.names,
    monthlyPhp: (prices?.care[clinic.plan_tier].monthly ?? PLANS[clinic.plan_tier].launchPricePhp) + addons.php,
    state,
    periodEndsAt,
    lastInvoice:
      invoices.find((invoice) => invoice.clinic_id === clinic.id && invoice.kind === "invoice" && invoice.status !== "void") ??
      null,
  };
}

export function studioAccount(studio: ControlStudio, now: Date, prices?: PriceList): BillingAccount {
  const addons = addonFees(studio.plan_tier, studio);
  let state: BillingState = studio.status === "suspended" ? "suspended" : "paying";
  let periodEndsAt: Date | null = null;
  if (state === "paying" && studio.trial_ends_at) {
    const endsAt = new Date(studio.trial_ends_at);
    if (!Number.isNaN(endsAt.getTime())) {
      const graceEnds = new Date(endsAt.getTime() + TRIAL_GRACE_DAYS * DAY_MS);
      if (endsAt > now) [state, periodEndsAt] = ["trial", endsAt];
      else if (graceEnds > now) [state, periodEndsAt] = ["grace", graceEnds];
      else state = "locked";
    }
  }
  return {
    product: "studio",
    id: studio.id,
    name: studio.name,
    address: studio.custom_domain ?? studio.slug,
    href: `/admin/studios/${studio.id}`,
    packageName: `${studio.plan_tier} · ${STUDIO_PLANS[studio.plan_tier].name}`,
    addons: addons.names,
    monthlyPhp: (prices?.studio[studio.plan_tier].monthly ?? STUDIO_PLANS[studio.plan_tier].launchPricePhp) + addons.php,
    state,
    periodEndsAt,
    lastInvoice: null,
  };
}

const ORDER: Record<BillingState, number> = { grace: 0, trial: 1, paying: 2, locked: 3, suspended: 4 };

/** Start of the current month in Manila (UTC+8, no DST). */
export function manilaMonthStart(now: Date): Date {
  const manila = new Date(now.getTime() + 8 * 3_600_000);
  return new Date(Date.UTC(manila.getUTCFullYear(), manila.getUTCMonth(), 1) - 8 * 3_600_000);
}

export async function getBillingOverview(admin: PlatformAdmin, now: Date): Promise<BillingOverview> {
  const inventoryConnected = INVENTORY_SHOWN && inventorySource(admin) !== null;
  const [clinics, studios, invoices, stores, prices] = await Promise.all([
    listClinics(admin, now),
    isStudioConnected() ? listControlStudios(admin) : Promise.resolve(null),
    listInvoices(admin),
    inventoryConnected ? listStores(admin).catch(() => null) : Promise.resolve(null),
    getPriceList(),
  ]);
  const sorted = [...invoices].sort((a, b) => b.created_at.localeCompare(a.created_at));

  const accounts: BillingAccount[] = clinics.map((clinic) => careAccount(clinic, now, sorted, prices));
  if (studios?.ok) accounts.push(...studios.data.map((studio) => studioAccount(studio, now, prices)));
  for (const store of stores ?? []) {
    accounts.push({
      product: "inventory",
      id: store.id,
      name: store.name,
      address: store.slug,
      href: `/admin/inventory/${store.id}`,
      packageName: inventoryPlanLabel(store.plan_tier),
      addons: store.has_logbook_export ? ["Logbook export"] : [],
      monthlyPhp: storeMonthlyFee(store),
      state: "paying",
      periodEndsAt: null,
      lastInvoice: null,
    });
  }
  accounts.sort(
    (a, b) =>
      ORDER[a.state] - ORDER[b.state] ||
      (a.periodEndsAt?.getTime() ?? 0) - (b.periodEndsAt?.getTime() ?? 0) ||
      b.monthlyPhp - a.monthlyPhp ||
      a.name.localeCompare(b.name),
  );

  const monthStart = manilaMonthStart(now);
  return {
    accounts,
    unpaid: sorted
      .filter((invoice) => invoice.kind === "invoice" && invoice.status === "sent")
      .sort((a, b) => a.created_at.localeCompare(b.created_at)),
    paidThisMonth: sorted.filter(
      (invoice) => invoice.status === "paid" && invoice.paid_at && new Date(invoice.paid_at) >= monthStart,
    ),
    studioError: studios && !studios.ok ? studios.message : studios === null ? "VELTYStudio is not connected." : null,
    inventoryConnected,
  };
}
