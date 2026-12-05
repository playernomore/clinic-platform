import type { PlanTier } from "@/types/database";

/**
 * Public clinic website pages per subscription tier.
 *   A: one-page template site + booking
 *   B: 5-page site (Home, Doctors, Services, Gallery, Contact) + booking
 *   C: B + Branches and per-branch pages
 */
export type SitePage = "home" | "doctors" | "services" | "gallery" | "contact" | "branches" | "book";

const TIER_PAGES: Record<PlanTier, SitePage[]> = {
  A: ["home", "book"],
  B: ["home", "doctors", "services", "gallery", "contact", "book"],
  C: ["home", "doctors", "services", "gallery", "branches", "contact", "book"],
};

export const PAGE_LABELS: Record<SitePage, string> = {
  home: "Home",
  doctors: "Doctors",
  services: "Services",
  gallery: "Gallery",
  branches: "Branches",
  contact: "Contact",
  book: "Book",
};

export function hasPage(tier: PlanTier, page: SitePage): boolean {
  return TIER_PAGES[tier].includes(page);
}

/** Pages shown in the header nav (booking has its own button). */
export function navPages(tier: PlanTier): SitePage[] {
  return TIER_PAGES[tier].filter((page) => page !== "book");
}

/**
 * Link base for the public site. When proxy.ts rewrote a clinic host
 * (demo-tier-a.yourapp.ph/doctors or a custom domain), links are root
 * relative. When the site is opened at /sites/<slug>/… directly, links keep
 * that prefix.
 */
export function siteBase(slug: string, rewritten: boolean): string {
  return rewritten ? "" : `/sites/${slug}`;
}

export function pageHref(base: string, page: SitePage | string): string {
  const path = page === "home" ? "" : `/${page}`;
  return `${base}${path}` || "/";
}
