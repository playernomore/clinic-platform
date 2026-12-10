/**
 * The VELTY products the Control Panel manages, in nav order. Every product
 * section uses the same header and tabs (components/admin/product-header.tsx).
 */
export type ProductKey = "care" | "studio" | "inventory" | "dine" | "hotel";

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
 * Products shown in the Control Panel. VELTY Dine and VELTY Hotel stay in the
 * registry but are hidden until they are built and launched (Jefferson,
 * 2026-12-10): add them back here when they go live.
 */
export const PRODUCT_ORDER: ProductKey[] = (["care", "studio", "inventory", "dine", "hotel"] as ProductKey[]).filter(
  (key) => PRODUCTS[key].launched,
);

export function isProductKey(value: unknown): value is ProductKey {
  return typeof value === "string" && value in PRODUCTS;
}
