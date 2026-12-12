import "server-only";

import { cache } from "react";

import { ERP_PLANS } from "@/lib/erp/data";
import { PLANS } from "@/lib/plans";
import { STUDIO_PLANS } from "@/lib/products/studio";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isDemoModeEnabled } from "@/lib/tenant";

/**
 * The VELTY price list (028 app_prices), edited on the Control Panel's Plans
 * page. The Clinic app bills from it; the Photo Studio app, the Business app
 * and veltysolutions.com read it from GET /api/public/prices. When the table
 * is missing or the database is not set up (demo), the rate card in code is
 * used, so nothing breaks before 028 is run.
 */
export type Price = { monthly: number; annual: number };
export type PriceList = {
  care: Record<"A" | "B" | "C", Price>;
  studio: Record<"A" | "B" | "C", Price>;
  erp: Record<"starter" | "growth" | "scale", Price>;
};
export type PriceProduct = keyof PriceList;

export type AddonBilling = "monthly" | "prepaid" | "one_time";
export type AddonPrice = { code: string; name: string; note: string | null; billing: AddonBilling; price: number; priceMax: number | null };
export type AddonProduct = "care" | "studio" | "erp" | "all";
export type AddonList = Record<AddonProduct, AddonPrice[]>;

export const ADDON_PRODUCT_LABEL: Record<AddonProduct, string> = {
  care: "Clinic App add-ons",
  studio: "Photo Studio App add-ons",
  erp: "Business Management App add-ons",
  all: "Done-for-you services (every app)",
};

const a = (code: string, name: string, billing: AddonBilling, price: number, note: string | null = null, priceMax: number | null = null): AddonPrice => ({
  code,
  name,
  note,
  billing,
  price,
  priceMax,
});

/** Mirrors the 028 seed (the 2026-12-10 rate card). */
export function defaultAddons(): AddonList {
  return {
    care: [
      a("addon_dispensary", "In-clinic dispensary and medicine inventory", "monthly", 490, "First-expiry-first-out stock for your clinic pharmacy"),
      a("addon_custom_templates", "Specialty SOAP and custom Rx templates", "monthly", 249, "Notes and prescriptions made for your specialty"),
      a("addon_extra_doctor", "Extra reliever doctor seat", "monthly", 390),
      a("addon_storage_25gb", "Extra 25 GB storage", "monthly", 290),
      a("addon_sms_500", "500 SMS reminders", "prepaid", 500, "Prepaid credits that never expire"),
      a("addon_extra_branch", "Extra branch", "monthly", 490),
      a("addon_audit_logs", "Privacy and audit log", "monthly", 290, "Who viewed, edited, printed or downloaded each chart"),
      a("reports", "Reports", "monthly", 990),
      a("billing", "Billing", "monthly", 990),
    ],
    studio: [
      a("storage_100gb", "Extra 100 GB gallery storage", "monthly", 390),
      a("extra_photographer", "Extra associate photographer seat", "monthly", 290),
      a("sms_500", "500 SMS alerts", "prepaid", 500, '"Gallery ready" and balance reminders, prepaid'),
      a("reports", "Reports", "monthly", 990),
      a("billing", "Billing ledger", "monthly", 990),
    ],
    erp: [
      a("extra_user", "Extra user", "monthly", 290),
      a("extra_branch", "Extra branch or warehouse", "monthly", 1490),
      a("sms_500", "500 SMS reminders", "prepaid", 500, "Payment and delivery reminders, prepaid"),
    ],
    all: [
      a("service_setup_branding", "Portal and branding setup", "one_time", 2500, null, 3000),
      a("service_data_encoding", "Paper-to-cloud data encoding", "one_time", 1500),
      a("service_social_booking", 'Facebook "Book Now" and Google Maps', "one_time", 1000),
      a("service_staff_training", "Staff training", "one_time", 1000),
      a("service_privacy_kit", "Data Privacy kit", "one_time", 1000),
    ],
  };
}

/** "₱490/mo", "₱500 prepaid", "₱2,500 – ₱3,000". */
export function addonPriceLabel(item: Pick<AddonPrice, "billing" | "price" | "priceMax">): string {
  const peso = (n: number) => `₱${n.toLocaleString("en-PH")}`;
  const base = item.priceMax && item.priceMax > item.price ? `${peso(item.price)} – ${peso(item.priceMax)}` : peso(item.price);
  return item.billing === "monthly" ? `+${base}/mo` : item.billing === "prepaid" ? `${base} prepaid` : base;
}

export const PRICE_TIERS: { [P in PriceProduct]: (keyof PriceList[P])[] } = {
  care: ["A", "B", "C"],
  studio: ["A", "B", "C"],
  erp: ["starter", "growth", "scale"],
};

export function defaultPrices(): PriceList {
  const tri = <T extends string>(keys: readonly T[], f: (k: T) => Price) =>
    Object.fromEntries(keys.map((k) => [k, f(k)])) as Record<T, Price>;
  return {
    care: tri(["A", "B", "C"] as const, (t) => ({ monthly: PLANS[t].launchPricePhp, annual: PLANS[t].annualPricePhp })),
    studio: tri(["A", "B", "C"] as const, (t) => ({ monthly: STUDIO_PLANS[t].launchPricePhp, annual: STUDIO_PLANS[t].annualPricePhp })),
    erp: tri(["starter", "growth", "scale"] as const, (t) => ({ monthly: ERP_PLANS[t].monthlyPhp, annual: ERP_PLANS[t].annualMonthlyPhp })),
  };
}

export type PriceListMeta = {
  prices: PriceList;
  addons: AddonList;
  /** velty-admin: the price list from VELTY Admin (api.veltysolutions.com), which now owns prices. */
  source: "velty-admin" | "database" | "code";
  updatedAt: string | null;
  updatedBy: string | null;
};

const hasDatabase = () => isSupabaseConfigured() && !!process.env.SUPABASE_SERVICE_ROLE_KEY;

/**
 * VELTY Admin (controlpanel.veltysolutions.com) now owns the price list and publishes it at
 * api.veltysolutions.com/v1/prices. When it answers, its prices win; otherwise this app keeps using
 * its own 028 table, then the rate card in code, so billing never stops.
 */
type VeltyFeed = {
  care?: Record<string, { monthly?: unknown; annual?: unknown }>;
  studio?: Record<string, { monthly?: unknown; annual?: unknown }>;
  erp?: Record<string, { monthly?: unknown; annual?: unknown }>;
  addons?: Partial<Record<AddonProduct, { code?: unknown; name?: unknown; note?: unknown; billing?: unknown; price?: unknown; priceMax?: unknown }[]>>;
  updatedAt?: unknown;
};
const VELTY_PRICES_URL = () => process.env.VELTY_PRICES_URL || "https://api.veltysolutions.com/v1/prices";
const wholePeso = (n: unknown): number | null => (typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 1_000_000 ? n : null);

const readVeltyFeed = cache(async (): Promise<VeltyFeed | null> => {
  // Demo builds and local development use this app's own prices.
  if (isDemoModeEnabled() || process.env.NODE_ENV !== "production") return null;
  try {
    const res = await fetch(VELTY_PRICES_URL(), { signal: AbortSignal.timeout(3000), redirect: "error" });
    if (!res.ok || !(res.headers.get("content-type") ?? "").includes("application/json")) return null;
    const feed = (await res.json()) as VeltyFeed;
    return feed && typeof feed === "object" && feed.care ? feed : null;
  } catch {
    return null;
  }
});

function feedAddons(feed: VeltyFeed): AddonList | null {
  if (!feed.addons) return null;
  const out: AddonList = { care: [], studio: [], erp: [], all: [] };
  for (const product of ["care", "studio", "erp", "all"] as const) {
    for (const row of feed.addons[product] ?? []) {
      const price = wholePeso(row.price);
      const billing = row.billing === "monthly" || row.billing === "prepaid" || row.billing === "one_time" ? row.billing : null;
      if (typeof row.code !== "string" || typeof row.name !== "string" || price === null || !billing) continue;
      out[product].push(a(row.code, row.name, billing, price, typeof row.note === "string" ? row.note : null, wholePeso(row.priceMax)));
    }
  }
  return out;
}

export const getAddonList = cache(async (): Promise<AddonList> => {
  const list = defaultAddons();
  const feed = await readVeltyFeed();
  const fromVelty = feed ? feedAddons(feed) : null;
  if (fromVelty) return fromVelty;
  if (!hasDatabase()) return list;
  try {
    const { data, error } = await createAdminClient().from("app_addon_prices").select("*").order("sort_order");
    if (error || !data?.length) return list;
    const out: AddonList = { care: [], studio: [], erp: [], all: [] };
    for (const row of data) {
      out[row.product]?.push(a(row.code, row.name, row.billing, row.price_php, row.note, row.price_max_php));
    }
    return out;
  } catch {
    return list;
  }
});

/** Price and label for the Upgrade Modal, or undefined to use the rate card in code. */
export async function upgradePrice(code: string): Promise<{ php: number; label: string } | undefined> {
  const list = await getAddonList();
  const row = [...list.care, ...list.all].find((item) => item.code === code);
  return row ? { php: row.price, label: addonPriceLabel(row).replace(/^\+/, "") } : undefined;
}

/** The price of one add-on or service by its code (Clinic app add-ons and services), or null. */
export async function addonPrice(code: string): Promise<number | null> {
  const list = await getAddonList();
  return [...list.care, ...list.all].find((item) => item.code === code)?.price ?? null;
}

export const getPriceListWithMeta = cache(async (): Promise<PriceListMeta> => {
  const prices = defaultPrices();
  const addons = await getAddonList();
  const feed = await readVeltyFeed();
  if (feed) {
    for (const product of ["care", "studio", "erp"] as const) {
      const table = prices[product] as Record<string, Price>;
      for (const tier of Object.keys(table)) {
        const monthly = wholePeso(feed[product]?.[tier]?.monthly);
        const annual = wholePeso(feed[product]?.[tier]?.annual);
        if (monthly && annual) table[tier] = { monthly, annual };
      }
    }
    const updatedAt = typeof feed.updatedAt === "string" ? feed.updatedAt : null;
    return { prices, addons, source: "velty-admin", updatedAt, updatedBy: "VELTY Admin" };
  }
  if (!hasDatabase()) return { prices, addons, source: "code", updatedAt: null, updatedBy: null };
  try {
    const { data, error } = await createAdminClient().from("app_prices").select("*");
    if (error || !data?.length) return { prices, addons, source: "code", updatedAt: null, updatedBy: null };
    let latest: { at: string; by: string | null } | null = null;
    for (const row of data) {
      const table = prices[row.product] as Record<string, Price> | undefined;
      if (!table || !(row.tier in table)) continue;
      table[row.tier] = { monthly: row.monthly_php, annual: row.annual_monthly_php };
      if (!latest || row.updated_at > latest.at) latest = { at: row.updated_at, by: row.updated_by };
    }
    return { prices, addons, source: "database", updatedAt: latest?.at ?? null, updatedBy: latest?.by ?? null };
  } catch {
    return { prices, addons, source: "code", updatedAt: null, updatedBy: null };
  }
});

export async function getPriceList(): Promise<PriceList> {
  return (await getPriceListWithMeta()).prices;
}

/** Whole pesos, 1 to 1,000,000. */
export function parsePeso(value: FormDataEntryValue | null): number | null {
  const n = Number(String(value ?? "").replace(/[₱,\s]/g, ""));
  return Number.isInteger(n) && n >= 1 && n <= 1_000_000 ? n : null;
}

/** Saves one app's prices and logs every change. Call only after requirePlatformAdmin(). */
export async function saveProductPrices(
  product: PriceProduct,
  next: Record<string, Price>,
  by: string,
): Promise<{ ok: true; changed: number } | { ok: false; message: string }> {
  const current = (await getPriceListWithMeta()).prices[product] as Record<string, Price>;
  const db = createAdminClient();
  const at = new Date().toISOString();
  let changed = 0;
  for (const tier of PRICE_TIERS[product] as string[]) {
    const price = next[tier];
    if (!price) continue;
    if (price.annual > price.monthly) return { ok: false, message: "The yearly price per month can't be higher than the monthly price." };
    const old = current[tier];
    if (old && old.monthly === price.monthly && old.annual === price.annual) continue;
    const { error } = await db
      .from("app_prices")
      .upsert({ product, tier, monthly_php: price.monthly, annual_monthly_php: price.annual, updated_at: at, updated_by: by });
    if (error) return { ok: false, message: "Prices could not be saved. Has migration 028 been run?" };
    await db.from("app_price_changes").insert({
      product,
      tier,
      old_monthly_php: old?.monthly ?? null,
      new_monthly_php: price.monthly,
      old_annual_monthly_php: old?.annual ?? null,
      new_annual_monthly_php: price.annual,
      changed_by: by,
    });
    changed++;
  }
  return { ok: true, changed };
}

/**
 * Saves the prices of one group of add-ons (names and codes stay as they are).
 * Clinic add-ons and services with an upgrade_catalog code are copied there,
 * so invoices and add-on billing use the new price. Call only after requirePlatformAdmin().
 */
export async function saveAddonPrices(
  product: AddonProduct,
  next: Record<string, { price: number; priceMax: number | null }>,
  by: string,
): Promise<{ ok: true; changed: number } | { ok: false; message: string }> {
  const current = (await getAddonList())[product];
  const db = createAdminClient();
  const at = new Date().toISOString();
  let changed = 0;
  for (const item of current) {
    const price = next[item.code];
    if (!price) continue;
    if (price.priceMax !== null && price.priceMax <= price.price) price.priceMax = null;
    if (price.price === item.price && price.priceMax === item.priceMax) continue;
    const { error } = await db
      .from("app_addon_prices")
      .update({ price_php: price.price, price_max_php: price.priceMax, updated_at: at, updated_by: by })
      .eq("product", product)
      .eq("code", item.code);
    if (error) return { ok: false, message: "Prices could not be saved. Has migration 028 been run?" };
    if (product === "care" || product === "all") {
      await db.from("upgrade_catalog").update({ price_php: price.price }).eq("code", item.code);
    }
    await db.from("app_price_changes").insert({
      product,
      tier: item.code,
      old_monthly_php: item.price,
      new_monthly_php: price.price,
      old_annual_monthly_php: item.priceMax,
      new_annual_monthly_php: price.priceMax ?? price.price,
      changed_by: by,
    });
    changed++;
  }
  return { ok: true, changed };
}
