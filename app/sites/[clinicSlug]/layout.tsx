import { Suspense, type CSSProperties, type ReactNode } from "react";
import type { Metadata } from "next";
import { io } from "next/cache";

import { ClinicMark } from "@/components/site/clinic-mark";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { getSiteClinic, loadSite } from "@/lib/site";
import { isDemoModeEnabled } from "@/lib/tenant";
import { currentTime } from "@/lib/time";
import { isTrialEnded } from "@/lib/trial";
import { getPublicVideoInfo } from "@/lib/video/public";

export async function generateMetadata({ params }: LayoutProps<"/sites/[clinicSlug]">): Promise<Metadata> {
  const { clinicSlug } = await params;
  const site = await getSiteClinic(clinicSlug);
  if (!site) return { title: "Clinic not found" };

  const { clinic, theme } = site;
  const description =
    theme.tagline ?? `${clinic.name}${theme.specialty ? `, ${theme.specialty}` : ""}. Book your appointment online.`;
  return {
    title: { default: clinic.name, template: `%s · ${clinic.name}` },
    description,
    openGraph: { title: clinic.name, description, type: "website", siteName: clinic.name },
  };
}

/** Shared shell for every public clinic page: theme colours, header, footer. */
export default function ClinicSiteLayout({ children, params }: LayoutProps<"/sites/[clinicSlug]">) {
  return (
    <Suspense fallback={<SiteSkeleton />}>
      <SiteShell params={params}>{children}</SiteShell>
    </Suspense>
  );
}

async function SiteShell({ params, children }: { params: Promise<{ clinicSlug: string }>; children: ReactNode }) {
  const { clinicSlug } = await params;
  const site = await loadSite(clinicSlug);
  const style = {
    "--clinic-primary": site.theme.primaryColor,
    "--clinic-accent": site.theme.accentColor,
  } as CSSProperties;

  await io();
  // 021: an ended free trial looks like a paused site to patients.
  if (site.clinic.status === "suspended" || isTrialEnded(site.clinic, currentTime())) {
    return (
      <div style={style} className="flex min-h-full flex-1 flex-col">
        <main className="flex flex-1 items-center justify-center px-6 py-24 text-center">
          <div className="max-w-md space-y-3">
            <ClinicMark name={site.clinic.name} logoUrl={site.theme.logoUrl} className="mx-auto size-12" />
            <h1 className="text-2xl font-semibold">{site.clinic.name}</h1>
            <p className="text-muted-foreground">
              Our website and online booking are temporarily unavailable.
              {site.theme.phone ? ` Please call ${site.theme.phone} to book or ask about your appointment.` : " Please contact the clinic directly."}
            </p>
          </div>
        </main>
        {isDemoModeEnabled() && <div aria-hidden className="h-28 bg-muted/40" />}
      </div>
    );
  }

  return (
    <div style={style} className="flex min-h-full flex-1 flex-col">
      <SiteHeader site={site} videoOn={(await getPublicVideoInfo(site.clinic.slug)).available} />
      <main className="flex-1">{children}</main>
      <SiteFooter site={site} />
      {/* Room for the floating Sales Demo Bar so it never covers the footer. */}
      {isDemoModeEnabled() && <div aria-hidden className="h-28 bg-muted/40" />}
    </div>
  );
}

function SiteSkeleton() {
  return (
    <div className="flex-1">
      <div className="h-16 border-b" />
      <div className="mx-auto max-w-6xl animate-pulse px-6 py-16">
        <div className="h-6 w-40 rounded bg-muted" />
        <div className="mt-4 h-12 w-2/3 rounded bg-muted" />
        <div className="mt-4 h-5 w-1/2 rounded bg-muted" />
      </div>
    </div>
  );
}
