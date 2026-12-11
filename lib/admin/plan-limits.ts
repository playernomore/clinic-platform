import { ERP_PLANS } from "@/lib/erp/data";
import { PLANS, UPGRADE_CATALOG, formatLimit } from "@/lib/plans";
import { STUDIO_PLANS } from "@/lib/products/studio";
import type { ProductKey } from "@/lib/admin/products";

/**
 * What each plan includes in every live app, for the Control Panel's Plans
 * page. Numbers come from each app's own plan table (Care: lib/plans.ts,
 * Studio: STUDIO_PLANS, Business: ERP_PLANS), which match
 * veltysolutions.com/pricing. Each app enforces its own limits.
 */
export type PlanColumn = { name: string; monthlyPhp: number; annualPhp: number };
export type AddonPrice = { name: string; price: string };
export type PlanTable = {
  product: ProductKey;
  appName: string;
  plans: PlanColumn[];
  rows: { label: string; values: string[] }[];
  addons: AddonPrice[];
  enforced: string;
};

const GB = 1024 ** 3;
const ERP_BRANCHES = { starter: 1, growth: 1, scale: 3 } as const;

export function planTables(): PlanTable[] {
  const care = [PLANS.A, PLANS.B, PLANS.C];
  const studio = [STUDIO_PLANS.A, STUDIO_PLANS.B, STUDIO_PLANS.C];
  const erp = (["starter", "growth", "scale"] as const).map((key) => ({ key, ...ERP_PLANS[key] }));
  return [
    {
      product: "care",
      appName: "Clinic App",
      plans: care.map((p) => ({ name: p.name, monthlyPhp: p.launchPricePhp, annualPhp: p.annualPricePhp })),
      rows: [
        { label: "Doctors", values: care.map((p) => formatLimit(p.maxDoctors)) },
        { label: "Front desk staff", values: care.map((p) => formatLimit(p.maxStaff)) },
        { label: "Branches", values: care.map((p) => formatLimit(p.maxBranches)) },
        { label: "Record storage", values: care.map((p) => `${Math.round(p.storageQuotaBytes / GB)} GB`) },
        { label: "Website gallery photos", values: care.map((p) => (p.maxGalleryPhotos ? String(p.maxGalleryPhotos) : "None")) },
        { label: "Google Drive", values: care.map((p) => (p.driveSync === "none" ? "None" : p.driveSync === "optional" ? "Daily backup" : "Live sync")) },
      ],
      // What the clinic app actually bills (UPGRADE_CATALOG, 014).
      addons: Object.values(UPGRADE_CATALOG)
        .filter((u) => u.code.startsWith("addon_"))
        .map((u) => ({ name: u.name, price: u.priceLabel })),
      enforced: "Seats, branches, storage and gallery are blocked in the database. Add-ons raise a single clinic's limits.",
    },
    {
      product: "studio",
      appName: "Photo Studio App",
      plans: studio.map((p) => ({ name: p.name, monthlyPhp: p.launchPricePhp, annualPhp: p.annualPricePhp })),
      rows: [
        { label: "Photographers", values: studio.map((p) => formatLimit(p.maxPhotographers)) },
        { label: "Front desk staff", values: studio.map((p) => formatLimit(p.maxStaff)) },
        { label: "Gallery storage", values: studio.map((p) => `${p.storageGb} GB`) },
      ],
      // As on veltysolutions.com/pricing.
      addons: [
        { name: "Extra 100 GB gallery storage", price: "₱390/mo" },
        { name: "Extra associate photographer seat", price: "₱290/mo" },
        { name: "500 SMS alerts", price: "₱500 prepaid" },
      ],
      enforced: "Seats and storage are blocked in VELTYStudio's database. Change a studio's limits on its page here.",
    },
    {
      product: "erp",
      appName: "Business Management App",
      plans: erp.map((p) => ({ name: p.name, monthlyPhp: p.monthlyPhp, annualPhp: p.annualMonthlyPhp })),
      rows: [
        { label: "Users (owner included)", values: erp.map((p) => String(p.users)) },
        { label: "Branches or warehouses", values: erp.map((p) => String(ERP_BRANCHES[p.key])) },
        { label: "Purchasing, supplier bills, books", values: erp.map((p) => (p.key === "starter" ? "No" : "Yes")) },
      ],
      // As on veltysolutions.com/pricing.
      addons: [
        { name: "Extra user", price: "₱290/mo" },
        { name: "Extra branch or warehouse", price: "₱1,490/mo" },
        { name: "500 SMS reminders", price: "₱500 prepaid" },
      ],
      enforced: "Users and Starter's locked features are blocked in the app's database. Branches: one location only until multi-branch is built.",
    },
  ];
}
