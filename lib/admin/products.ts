/**
 * The VELTY products the Control Panel manages, in nav order. Every product
 * section uses the same header and tabs (components/admin/product-header.tsx).
 */
export type ProductKey = "care" | "studio" | "erp" | "inventory" | "dine" | "hotel";

export type ProductInfo = {
  key: ProductKey;
  name: string;
  tagline: string;
  /** Plural word for its customers, e.g. "Clinics". */
  customers: string;
  /** Singular, lowercase, for "New clinic". */
  customer: string;
  href: string;
  /** Page to add a customer, when staff can create one from the panel. */
  newHref?: string;
  /** Whether its free trials show on /admin/trials. */
  hasTrials: boolean;
  launched: boolean;
  /** Shown in the panel with a "Coming soon" page before it launches. */
  comingSoon?: boolean;
  /**
   * Switched off and hidden everywhere in the panel. Its data is kept and its
   * pages still open by direct link; flip this back to bring it back.
   */
  disabled?: boolean;
};

export const PRODUCTS: Record<ProductKey, ProductInfo> = {
  care: {
    key: "care",
    name: "VELTYCare",
    tagline: "Clinics and doctors",
    customers: "Clinics",
    customer: "clinic",
    href: "/admin/clinics",
    newHref: "/admin/clinics/new",
    hasTrials: true,
    launched: true,
  },
  studio: {
    key: "studio",
    name: "VELTYStudio",
    tagline: "Photographers and studios",
    customers: "Studios",
    customer: "studio",
    href: "/admin/studios",
    hasTrials: true,
    launched: true,
  },
  erp: {
    key: "erp",
    name: "VELTY ERP",
    tagline: "Business management for stores and companies",
    customers: "Companies",
    customer: "company",
    href: "/admin/erp",
    hasTrials: false,
    launched: false,
    comingSoon: true,
  },
  /** Disabled 2026-12-10 (Jefferson): replaced by VELTY ERP, a new product. Stores and data are kept. */
  inventory: {
    key: "inventory",
    name: "VELTY Inventory",
    tagline: "Pharmacy and store stock and sales",
    customers: "Stores",
    customer: "store",
    href: "/admin/inventory",
    newHref: "/admin/inventory/new",
    hasTrials: false,
    launched: false,
    disabled: true,
  },
  dine: {
    key: "dine",
    name: "VELTY Dine",
    tagline: "Cafés and restaurants",
    customers: "Restaurants",
    customer: "restaurant",
    href: "/admin/dine",
    hasTrials: false,
    launched: false,
  },
  hotel: {
    key: "hotel",
    name: "VELTY Hotel",
    tagline: "Hotels, resorts and inns",
    customers: "Hotels",
    customer: "hotel",
    href: "/admin/hotel",
    hasTrials: false,
    launched: false,
  },
};

/**
 * Products shown in the Control Panel: launched ones and VELTY ERP (coming
 * soon). VELTY Dine and VELTY Hotel stay in the registry but are hidden until
 * they are built and launched (Jefferson, 2026-12-10). VELTY Inventory is
 * disabled and replaced by VELTY ERP (Jefferson, 2026-12-10).
 */
export const PRODUCT_ORDER: ProductKey[] = (["care", "studio", "erp", "inventory", "dine", "hotel"] as ProductKey[]).filter(
  (key) => (PRODUCTS[key].launched || PRODUCTS[key].comingSoon) && !PRODUCTS[key].disabled,
);

/** VELTY Inventory is switched off: hide its stores, demo, billing and health check. */
export const INVENTORY_ENABLED = !PRODUCTS.inventory.disabled;

export function isProductKey(value: unknown): value is ProductKey {
  return typeof value === "string" && value in PRODUCTS;
}
