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
  /** Whether its app is live (customer list and add-new link work). */
  launched: boolean;
  /** Whether it shows in the nav, overview, billing, demos and health. */
  shown: boolean;
};

export const PRODUCTS: Record<ProductKey, ProductInfo> = {
  care: {
    key: "care",
    name: "VELTY Care",
    tagline: "Clinics and doctors",
    customers: "Clinics",
    customer: "clinic",
    href: "/admin/clinics",
    newHref: "/admin/clinics/new",
    hasTrials: true,
    launched: true,
    shown: true,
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
    shown: true,
  },
  erp: {
    key: "erp",
    name: "VELTY ERP",
    // Sold as the "Business Management App" on veltysolutions.com (repo playernomore/velty-ims).
    tagline: "Business Management App",
    customers: "Businesses",
    customer: "business",
    href: "/admin/erp",
    hasTrials: true,
    launched: true,
    shown: true,
  },
  inventory: {
    key: "inventory",
    name: "VELTY Inventory",
    tagline: "Pharmacy and store stock and sales",
    customers: "Stores",
    customer: "store",
    href: "/admin/inventory",
    newHref: "/admin/inventory/new",
    hasTrials: false,
    launched: true,
    // Disabled (Jefferson, 2026-12-11); VELTY ERP will replace it later. Its pages
    // and data stay so it can come back; it is just hidden from the panel.
    shown: false,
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
    shown: false,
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
    shown: false,
  },
};

/**
 * Products shown in the Control Panel. VELTY Inventory (disabled, replaced by
 * VELTY ERP), VELTY Dine and VELTY Hotel stay in the registry
 * but are hidden: set `shown` to bring one back.
 */
export const PRODUCT_ORDER: ProductKey[] = (["care", "studio", "erp", "inventory", "dine", "hotel"] as ProductKey[]).filter(
  (key) => PRODUCTS[key].shown,
);

/** VELTY Inventory was disabled (VELTY ERP will replace it later). */
export const INVENTORY_SHOWN = PRODUCTS.inventory.shown;

export function isProductKey(value: unknown): value is ProductKey {
  return typeof value === "string" && value in PRODUCTS;
}
