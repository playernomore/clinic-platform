import type { PlanTier } from "@/types/database";

export type Plan = {
  tier: PlanTier;
  name: string;
  launchPricePhp: number;
  regularPricePhp: number;
  setupFeePhp: number;
  term: string;
  maxDoctors: number;
  maxStaff: number;
  branches: string;
  /** Branches allowed on the website and in booking. Mirrors plan_max_branches() in 005. */
  maxBranches: number;
  /** Photos on the website gallery (0 = no Gallery page). Mirrors plan_max_gallery() in 013. */
  maxGalleryPhotos: number;
  storageQuotaBytes: number;
  driveSync: "none" | "optional" | "realtime";
  features: string[];
};

/** Canonical subscription tiers. Keep limits in sync with supabase/seed.sql. */
export const PLANS: Record<PlanTier, Plan> = {
  A: {
    tier: "A",
    name: "Solo Practice",
    launchPricePhp: 2490,
    regularPricePhp: 2990,
    setupFeePhp: 0,
    term: "Month-to-month",
    maxDoctors: 1,
    maxStaff: 2,
    branches: "1 branch",
    maxBranches: 1,
    maxGalleryPhotos: 0,
    storageQuotaBytes: 16106127360,
    driveSync: "none",
    features: [
      "Branded booking & doctor profile page",
      "Live waiting-room queue",
      "Digital patient charts",
      "1-click patient PDF/ZIP export",
    ],
  },
  B: {
    tier: "B",
    name: "Growth Clinic",
    launchPricePhp: 4990,
    regularPricePhp: 5990,
    setupFeePhp: 0,
    term: "6-month term",
    maxDoctors: 5,
    maxStaff: 5,
    branches: "1–2 branches",
    maxBranches: 2,
    maxGalleryPhotos: 24,
    storageQuotaBytes: 53687091200,
    driveSync: "optional",
    features: [
      "Everything in Solo Practice",
      "Custom 5-page clinic website + photoshoot gallery",
      "Multi-doctor calendar routing",
      "Optional one-way Google Drive backup",
    ],
  },
  C: {
    tier: "C",
    name: "Managed Multi-Branch",
    launchPricePhp: 9990,
    regularPricePhp: 11990,
    setupFeePhp: 0,
    term: "12-month term",
    maxDoctors: 999,
    maxStaff: 999,
    branches: "3+ branches",
    maxBranches: 999,
    maxGalleryPhotos: 60,
    storageQuotaBytes: 161061273600,
    driveSync: "realtime",
    features: [
      "Everything in Growth Clinic",
      "Bespoke multi-branch website",
      "Real-time Google Drive sync",
    ],
  },
};

export const PLAN_LIST: Plan[] = [PLANS.A, PLANS.B, PLANS.C];

export const DEMO_SLUGS: Record<PlanTier, string> = {
  A: "demo-tier-a",
  B: "demo-tier-b",
  C: "demo-tier-c",
};

/** Displays 999 as "Unlimited". */
export function formatLimit(value: number): string {
  return value >= 999 ? "Unlimited" : String(value);
}

/**
 * Paid add-ons, switched on per clinic by VELTYCare in /admin and sold on top
 * of every package (Package C included) since 2026-12-06. includedIn stays so
 * a package can bundle one again later.
 */
export const ADDONS = {
  sms: {
    name: "SMS confirmations & reminders",
    priceLabel: "about ₱0.56 per text",
    includedIn: [] as PlanTier[],
  },
  reports: {
    name: "Reports",
    monthlyPricePhp: 990,
    priceLabel: "₱990/mo",
    includedIn: [] as PlanTier[],
  },
  billing: {
    name: "Billing",
    // Placeholder until the price is set.
    monthlyPricePhp: 990,
    priceLabel: "₱990/mo",
    includedIn: [] as PlanTier[],
  },
} as const;
