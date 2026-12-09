import { Suspense } from "react";
import type { Metadata } from "next";
import { Lock } from "lucide-react";

import { PageSkeleton } from "@/components/site/page-skeleton";
import { PORTAL_CODE_PATTERN } from "@/lib/portal/rules";
import { loadSite } from "@/lib/site";
import { PortalForm } from "./portal-form";

// The code in the URL is a secret: keep it out of search engines and Referer headers.
export const metadata: Metadata = {
  title: "My visits & documents",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function PortalPage({ params }: PageProps<"/sites/[clinicSlug]/p/[code]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Portal params={params} />
    </Suspense>
  );
}

async function Portal({ params }: { params: Promise<{ clinicSlug: string; code: string }> }) {
  const { clinicSlug, code } = await params;
  const site = await loadSite(clinicSlug);
  const valid = PORTAL_CODE_PATTERN.test(code);

  return (
    <div className="bg-[var(--clinic-accent)]">
      <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">My visits &amp; documents</h1>
        <p className="mt-1 text-muted-foreground">{site.clinic.name}</p>
        <div className="mt-6">
          {valid ? (
            <PortalForm slug={site.clinic.slug} code={code} clinicPhone={site.theme.phone} bookHref={site.href("book")} />
          ) : (
            <p className="rounded-2xl border bg-card p-6 text-sm shadow-sm">
              This link isn&apos;t valid. Please ask the clinic for a new portal link
              {site.theme.phone ? ` (${site.theme.phone})` : ""}.
            </p>
          )}
        </div>
        <p className="mt-6 flex items-start gap-2 text-xs text-muted-foreground">
          <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          Only your own visits and the documents your doctor released are shown here. Keep this link private. Your
          details are protected under the Data Privacy Act of 2012 (RA 10173).
        </p>
      </div>
    </div>
  );
}
