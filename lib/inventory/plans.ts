/**
 * VELTY Inventory (pharmacy POS, its own app and Supabase project) as the
 * control panel sees it. Mirrors velty-inventory/src/lib/plans.ts: the same
 * Package A/B/C ladder as VELTYCare, stored as starter / growth / multibranch.
 * Pure: no server imports, so client forms can use it too.
 */

export type InventoryTier = "starter" | "growth" | "multibranch";

export type InventoryPlan = {
  tier: InventoryTier;
  pkg: "A" | "B" | "C";
  name: string;
  /** Draft monthly price (2026-12-10) until VELTY confirms it. */
  monthlyPricePhp: number;
  /** Suggested limits when a store moves to this package; staff can override. */
  maxCounters: number;
  maxBranches: number;
  storageLimitBytes: number;
  /** Senior/PWD and Rx logbook export is part of the package. */
  logbookIncluded: boolean;
  googleDrive: boolean;
};

const GIB = 1024 ** 3;

export const INVENTORY_TIERS: InventoryTier[] = ["starter", "growth", "multibranch"];

export const INVENTORY_PLANS: Record<InventoryTier, InventoryPlan> = {
  starter: { tier: "starter", pkg: "A", name: "Starter", monthlyPricePhp: 1490, maxCounters: 1, maxBranches: 1, storageLimitBytes: 10 * GIB, logbookIncluded: false, googleDrive: false },
  growth: { tier: "growth", pkg: "B", name: "Growth", monthlyPricePhp: 2490, maxCounters: 3, maxBranches: 1, storageLimitBytes: 10 * GIB, logbookIncluded: true, googleDrive: true },
  multibranch: { tier: "multibranch", pkg: "C", name: "Multi-Branch", monthlyPricePhp: 4990, maxCounters: 5, maxBranches: 3, storageLimitBytes: 10 * GIB, logbookIncluded: true, googleDrive: true },
};

/** Logbook export on Package A without changing package. Draft price. */
export const LOGBOOK_ADDON_PRICE_PHP = 490;

export function isInventoryTier(value: unknown): value is InventoryTier {
  return typeof value === "string" && (INVENTORY_TIERS as string[]).includes(value);
}

/** "Package B · Growth"; the raw value when the tier is unknown. */
export function inventoryPlanLabel(tier: string): string {
  return isInventoryTier(tier) ? `Package ${INVENTORY_PLANS[tier].pkg} · ${INVENTORY_PLANS[tier].name}` : tier;
}

/** Same rule as the store app and its logbook RPCs. */
export function hasLogbookAccess(store: { plan_tier: string; has_logbook_export: boolean }): boolean {
  return store.has_logbook_export || store.plan_tier === "growth" || store.plan_tier === "multibranch";
}

/** Monthly fee: package price plus the logbook add-on when bought on Package A. */
export function storeMonthlyFee(store: { plan_tier: string; has_logbook_export: boolean }): number {
  if (!isInventoryTier(store.plan_tier)) return 0;
  const plan = INVENTORY_PLANS[store.plan_tier];
  return plan.monthlyPricePhp + (store.has_logbook_export && !plan.logbookIncluded ? LOGBOOK_ADDON_PRICE_PHP : 0);
}

/** The store's POS address, https://<slug>.veltysolutions.com. */
export function storeUrl(slug: string, rootDomain = "veltysolutions.com"): string {
  return rootDomain === "localhost" ? `http://${slug}.localhost:5173` : `https://${slug}.${rootDomain}`;
}

/** Subdomains the store app or the zone already use (velty-inventory src/lib/tenant.ts adds www/app/api/admin). */
const RESERVED_STORE_SLUGS = new Set(["www", "app", "api", "admin", "demo", "controlpanel", "control", "panel", "cp", "veltycare", "mail"]);

export function isReservedStoreSlug(slug: string): boolean {
  return RESERVED_STORE_SLUGS.has(slug) || slug.startsWith("velty");
}
