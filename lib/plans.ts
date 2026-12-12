import type { PlanTier } from "@/types/database";

export type Plan = {
  tier: PlanTier;
  name: string;
  /** Monthly price, month-to-month. */
  launchPricePhp: number;
  /** Monthly equivalent when billed yearly (about 15% off). */
  annualPricePhp: number;
  setupFeePhp: number;
  /** Same on every package: no contract, cancel anytime (decided 2026-12-12). */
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

/**
 * Canonical subscription tiers: Starter (A), Growth (B), Scale (C), as on
 * veltysolutions.com/pricing. Keep limits in sync with supabase/seed.sql and
 * plan_max_branches() (027).
 */
/** Shown beside every package: no lock-in term on any plan. */
export const NO_CONTRACT = "No contract · Cancel anytime";

export const PLANS: Record<PlanTier, Plan> = {
  A: {
    tier: "A",
    name: "Starter",
    launchPricePhp: 1490,
    annualPricePhp: 1265,
    setupFeePhp: 0,
    term: NO_CONTRACT,
    maxDoctors: 1,
    maxStaff: 2,
    branches: "1 branch",
    maxBranches: 1,
    maxGalleryPhotos: 0,
    storageQuotaBytes: 16106127360,
    driveSync: "none",
    features: [
      "1 doctor and 2 staff",
      "15 GB secure record storage",
      "Clinic website and 24/7 booking",
      "Live patient queue",
      "Digital patient charts",
    ],
  },
  B: {
    tier: "B",
    name: "Growth",
    launchPricePhp: 4990,
    annualPricePhp: 4240,
    setupFeePhp: 0,
    term: NO_CONTRACT,
    maxDoctors: 5,
    maxStaff: 8,
    branches: "1 branch",
    maxBranches: 1,
    maxGalleryPhotos: 24,
    storageQuotaBytes: 53687091200,
    driveSync: "optional",
    features: [
      "Everything in Starter",
      "5 doctors and 8 staff",
      "50 GB storage",
      "Daily Google Drive backup",
      "Multi-doctor scheduling",
    ],
  },
  C: {
    tier: "C",
    name: "Scale",
    launchPricePhp: 9990,
    annualPricePhp: 8490,
    setupFeePhp: 0,
    term: NO_CONTRACT,
    maxDoctors: 999,
    maxStaff: 999,
    branches: "Up to 3 branches",
    maxBranches: 3,
    maxGalleryPhotos: 60,
    storageQuotaBytes: 161061273600,
    driveSync: "realtime",
    features: [
      "Everything in Growth",
      "Unlimited doctors and staff",
      "Up to 3 branches",
      "150 GB storage",
      "Live Google Drive sync",
    ],
  },
};

export const PLAN_LIST: Plan[] = [PLANS.A, PLANS.B, PLANS.C];

export const DEMO_SLUGS: Record<PlanTier, string> = {
  A: "demo-tier-a",
  B: "demo-tier-b",
  C: "demo-tier-c",
};

/** "Starter plan", "Growth plan", "Scale plan": the name customers see. */
export function planLabel(tier: PlanTier): string {
  return `${PLANS[tier].name} plan`;
}

/** The next plan up, or null on Scale. */
export function nextPlan(tier: PlanTier): Plan | null {
  return tier === "A" ? PLANS.B : tier === "B" ? PLANS.C : null;
}

/** Displays 999 as "Unlimited". */
export function formatLimit(value: number): string {
  return value >= 999 ? "Unlimited" : String(value);
}

/**
 * Paid add-ons, switched on per clinic by VELTY Care in /admin and sold on top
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

// -----------------------------------------------------------------------------
// 014: Software add-ons and Done-For-You setup services. Mirrors
// public.upgrade_catalog; apply_clinic_upgrade() does what `effect` says.
// -----------------------------------------------------------------------------

export type UpgradeBillingType = "recurring" | "prepaid" | "one_time";

export type UpgradeCode =
  | "addon_dispensary"
  | "addon_custom_templates"
  | "addon_audit_logs"
  | "addon_staff_chat"
  | "addon_sms_500"
  | "addon_extra_doctor"
  | "addon_extra_branch"
  | "addon_storage_25gb"
  | "addon_reports"
  | "addon_billing"
  | "addon_online_payments"
  | "service_setup_branding"
  | "service_data_encoding"
  | "service_social_booking"
  | "service_privacy_kit"
  | "service_staff_training"
  | "service_payment_setup";

export type UpgradeItem = {
  code: UpgradeCode;
  name: string;
  billingType: UpgradeBillingType;
  pricePhp: number;
  priceLabel: string;
  /** One line for the Upgrade Modal and the admin panel. */
  effect: string;
  /** On/off add-ons can be bought once; the others stack. */
  stackable: boolean;
};

export const STORAGE_ADDON_BYTES = 26843545600;
export const SMS_CREDITS_PER_PACK = 500;

export const UPGRADE_CATALOG: Record<UpgradeCode, UpgradeItem> = {
  addon_dispensary: {
    code: "addon_dispensary",
    name: "In-Clinic Dispensary & Medicine Inventory",
    billingType: "recurring",
    pricePhp: 490,
    priceLabel: "₱490/mo",
    effect: "Lot/batch stock with FEFO expiry warnings, box-to-tablet conversion, Senior/PWD checkout and charge slips.",
    stackable: false,
  },
  addon_custom_templates: {
    code: "addon_custom_templates",
    name: "Specialty SOAP Templates",
    billingType: "recurring",
    pricePhp: 249,
    priceLabel: "₱249/mo",
    effect: "1-click SOAP templates for General Medicine, Pediatrics, OB-GYN, Dermatology and Dental. Included in Package B and C.",
    stackable: false,
  },
  addon_audit_logs: {
    code: "addon_audit_logs",
    name: "RA 10173 Privacy & Audit Log",
    billingType: "recurring",
    pricePhp: 290,
    priceLabel: "₱290/mo",
    effect: "Searchable log of who viewed, edited, printed or downloaded each patient chart.",
    stackable: false,
  },
  addon_staff_chat: {
    code: "addon_staff_chat",
    name: "Staff Chat & File Sharing",
    billingType: "recurring",
    pricePhp: 190,
    priceLabel: "₱190/mo",
    effect: "Private chat for your clinic team with file sharing (lab results, images, documents). Included in Package B and C.",
    stackable: false,
  },
  addon_sms_500: {
    code: "addon_sms_500",
    name: "500 SMS Reminder Credits",
    billingType: "prepaid",
    pricePhp: 500,
    priceLabel: "₱500 prepaid",
    effect: "Adds 500 SMS credits for appointment reminders. Credits never expire.",
    stackable: true,
  },
  addon_extra_doctor: {
    code: "addon_extra_doctor",
    name: "Extra Doctor Seat",
    billingType: "recurring",
    pricePhp: 390,
    priceLabel: "₱390/mo",
    effect: "One more active doctor account.",
    stackable: true,
  },
  addon_extra_branch: {
    code: "addon_extra_branch",
    name: "Extra Branch",
    billingType: "recurring",
    pricePhp: 490,
    priceLabel: "₱490/mo",
    effect: "One more branch on the website, booking and queue.",
    stackable: true,
  },
  addon_storage_25gb: {
    code: "addon_storage_25gb",
    name: "Extra 25 GB Storage",
    billingType: "recurring",
    pricePhp: 290,
    priceLabel: "₱290/mo",
    effect: "25 GB more for patient files and website images.",
    stackable: true,
  },
  addon_reports: {
    code: "addon_reports",
    name: "Reports",
    billingType: "recurring",
    pricePhp: 990,
    priceLabel: "₱990/mo",
    effect: "Visits, no-shows, waiting times, busiest hours, per-doctor numbers and HMO mix for any date range, with CSV.",
    stackable: false,
  },
  addon_billing: {
    code: "addon_billing",
    name: "Billing",
    billingType: "recurring",
    pricePhp: 990,
    priceLabel: "₱990/mo",
    effect: "Bill each visit with OR numbers, automatic Senior/PWD 20% discount, and what each HMO still owes you.",
    stackable: false,
  },
  addon_online_payments: {
    code: "addon_online_payments",
    name: "Online payments",
    billingType: "recurring",
    pricePhp: 490,
    priceLabel: "₱490/mo",
    effect: "Patients pay their bills online by card, GCash or Maya. The money goes straight to your own PayMongo account. Needs Billing.",
    stackable: false,
  },
  service_setup_branding: {
    code: "service_setup_branding",
    name: "Clinic Portal & Branding Setup",
    billingType: "one_time",
    pricePhp: 2500,
    priceLabel: "₱2,500 one-time",
    effect: "We set up your logo, colors, doctors, services and Rx letterhead for you.",
    stackable: false,
  },
  service_data_encoding: {
    code: "service_data_encoding",
    name: "Paper-to-Cloud Patient Encoding",
    billingType: "one_time",
    pricePhp: 1500,
    priceLabel: "₱1,500 per 100–300 records",
    effect: "We encode your paper patient records into VELTY Care.",
    stackable: true,
  },
  service_social_booking: {
    code: "service_social_booking",
    name: 'Facebook "Book Now" & Google Maps Setup',
    billingType: "one_time",
    pricePhp: 1000,
    priceLabel: "₱1,000 one-time",
    effect: "We connect your Facebook Page button and Google Business Profile to your booking page.",
    stackable: false,
  },
  service_privacy_kit: {
    code: "service_privacy_kit",
    name: "RA 10173 Clinic Privacy Starter Kit",
    billingType: "one_time",
    pricePhp: 1000,
    priceLabel: "₱1,000 one-time",
    effect: "Reception privacy notice and Data Processing Agreement, prepared for your clinic.",
    stackable: false,
  },
  service_staff_training: {
    code: "service_staff_training",
    name: "Staff & Secretary Training Session",
    billingType: "one_time",
    pricePhp: 1000,
    priceLabel: "₱1,000 one-time",
    effect: "A guided session for your front desk and doctors.",
    stackable: true,
  },
  service_payment_setup: {
    code: "service_payment_setup",
    name: "Done-for-you payment setup",
    billingType: "one_time",
    pricePhp: 1500,
    priceLabel: "₱1,500 one-time",
    effect: "On a screen-share call we help you open your PayMongo account, connect it, run a test payment and train your front desk.",
    stackable: false,
  },
};

export const UPGRADE_LIST: UpgradeItem[] = Object.values(UPGRADE_CATALOG);
export const ADDON_UPGRADES = UPGRADE_LIST.filter((item) => item.code.startsWith("addon_"));
export const SERVICE_UPGRADES = UPGRADE_LIST.filter((item) => item.code.startsWith("service_"));

export function isUpgradeCode(value: unknown): value is UpgradeCode {
  return typeof value === "string" && value in UPGRADE_CATALOG;
}

/** Specialty SOAP templates: the add-on, or Package B/C. Mirrors clinic_has_templates(). */
export function hasTemplates(clinic: { plan_tier: PlanTier; has_custom_templates: boolean }): boolean {
  return clinic.has_custom_templates || clinic.plan_tier !== "A";
}

/** 027: staff chat & file sharing: the add-on, or Package B/C. Mirrors clinic_has_chat(). */
export function hasStaffChat(clinic: { plan_tier: PlanTier; has_staff_chat: boolean }): boolean {
  return clinic.has_staff_chat || clinic.plan_tier !== "A";
}

/**
 * The price list (VELTY Admin, 028) names some Care add-ons without the addon_ prefix.
 * Maps a catalog code to the code its price is listed under.
 */
export const PRICE_LIST_CODE: Partial<Record<UpgradeCode, string>> = {
  addon_reports: "reports",
  addon_billing: "billing",
  addon_online_payments: "online_payments",
};

export function upgradeName(code: string): string {
  return isUpgradeCode(code) ? UPGRADE_CATALOG[code].name : code;
}
