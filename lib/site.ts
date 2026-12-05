import "server-only";

import { cache } from "react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { getPublicClinicBySlug } from "@/lib/clinic-directory";
import { PLANS } from "@/lib/plans";
import { hasPage, pageHref, siteBase, type SitePage } from "@/lib/site-pages";
import { TENANT_HEADER } from "@/lib/tenant";
import { parseThemeConfig } from "@/lib/theme";

/** Clinic lookup, de-duplicated across layout, metadata and page in one request. */
export const getSiteClinic = cache(async (slug: string) => {
  const clinic = await getPublicClinicBySlug(slug);
  if (!clinic) return null;
  return { clinic, theme: parseThemeConfig(clinic.theme_config), plan: PLANS[clinic.plan_tier] };
});

export type SiteContext = NonNullable<Awaited<ReturnType<typeof getSiteClinic>>> & {
  base: string;
  href: (page: SitePage | string) => string;
};

/**
 * Everything a public page needs. 404s when the clinic does not exist or the
 * page is not part of the clinic's package.
 */
export async function loadSite(slug: string, page?: SitePage): Promise<SiteContext> {
  const [site, headerStore] = await Promise.all([getSiteClinic(slug), headers()]);
  if (!site) notFound();
  if (page && !hasPage(site.clinic.plan_tier, page)) notFound();

  const base = siteBase(site.clinic.slug, headerStore.get(TENANT_HEADER) === site.clinic.slug);
  return { ...site, base, href: (target) => pageHref(base, target) };
}
