/**
 * VELTY Inventory (pharmacy and retail POS, its own app and Supabase project) as the
 * control panel sees it. Mirrors velty-inventory/src/lib/plans.ts: the same
 * Package A/B/C ladder as VELTY Care, stored as starter / growth / multibranch.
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
  /** Active branches (stores.max_branches); UNLIMITED_BRANCHES means no limit, as in the store app. */
  maxBranches: number;
  storageLimitBytes: number;
  /** Senior/PWD and Rx logbook export is part of the package. */
  logbookIncluded: boolean;
  googleDrive: boolean;
};

const GIB = 1024 ** 3;

/** stores.max_branches at or above this is "unlimited" (velty-inventory src/lib/plans.ts uses 999). */
export const UNLIMITED_BRANCHES = 999;

export const INVENTORY_TIERS: InventoryTier[] = ["starter", "growth", "multibranch"];

export const INVENTORY_PLANS: Record<InventoryTier, InventoryPlan> = {
  starter: { tier: "starter", pkg: "A", name: "Starter", monthlyPricePhp: 1290, maxCounters: 1, maxBranches: 1, storageLimitBytes: 10 * GIB, logbookIncluded: false, googleDrive: false },
  growth: { tier: "growth", pkg: "B", name: "Growth", monthlyPricePhp: 2990, maxCounters: 3, maxBranches: 2, storageLimitBytes: 10 * GIB, logbookIncluded: true, googleDrive: true },
  multibranch: { tier: "multibranch", pkg: "C", name: "Multi-Branch", monthlyPricePhp: 6490, maxCounters: 5, maxBranches: UNLIMITED_BRANCHES, storageLimitBytes: 10 * GIB, logbookIncluded: true, googleDrive: true },
};

/** "Unlimited", or the number of branches. */
export function formatBranchLimit(maxBranches: number): string {
  return maxBranches >= UNLIMITED_BRANCHES ? "Unlimited" : String(maxBranches);
}

/**
 * stores.business_type (velty-inventory migration velty_inventory_types.sql).
 * Pharmacy shows Senior/PWD checkout, Rx capture, logbooks and FDA LTO; retail
 * (sari-sari, mini mart, hardware, supplies) hides them. Only VELTY staff set it.
 */
export type InventoryBusinessType = "pharmacy" | "retail";

export const INVENTORY_BUSINESS_TYPES: InventoryBusinessType[] = ["pharmacy", "retail"];

export const INVENTORY_BUSINESS_NAMES: Record<InventoryBusinessType, { name: string; hint: string }> = {
  pharmacy: { name: "Pharmacy / drugstore", hint: "Senior/PWD checkout, Rx capture, logbooks, FDA LTO" },
  retail: { name: "Retail / general store", hint: "Sari-sari, mini mart, hardware, supplies. No pharmacy-only screens" },
};

export function isInventoryBusinessType(value: unknown): value is InventoryBusinessType {
  return typeof value === "string" && (INVENTORY_BUSINESS_TYPES as string[]).includes(value);
}

/** Stores from before the migration have no column; the database default is pharmacy. */
export function storeBusinessType(store: { business_type?: string | null }): InventoryBusinessType {
  return store.business_type === "retail" ? "retail" : "pharmacy";
}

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
