import { Suspense } from "react";
import type { Metadata } from "next";
import { Lock } from "lucide-react";

import { PageSkeleton } from "@/components/site/page-skeleton";
import { MANAGE_CODE_PATTERN } from "@/lib/booking/manage-rules";
import { loadSite } from "@/lib/site";
import { ManageForm } from "./manage-form";

// The code in the URL is a secret: keep it out of search engines and Referer headers.
export const metadata: Metadata = {
  title: "Manage your booking",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function ManagePage({ params }: PageProps<"/sites/[clinicSlug]/m/[code]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Manage params={params} />
    </Suspense>
  );
}

async function Manage({ params }: { params: Promise<{ clinicSlug: string; code: string }> }) {
  const { clinicSlug, code } = await params;
  const site = await loadSite(clinicSlug);
  const valid = MANAGE_CODE_PATTERN.test(code);

  return (
    <div className="bg-[var(--clinic-accent)]">
      <div className="mx-auto max-w-xl px-4 py-8 sm:px-6 sm:py-12">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Manage your booking</h1>
        <p className="mt-1 text-muted-foreground">{site.clinic.name}</p>
        <div className="mt-6">
          {valid ? (
            <ManageForm
              slug={site.clinic.slug}
              code={code}
              clinicName={site.clinic.name}
              clinicPhone={site.theme.phone}
              homeHref={site.href("home")}
              bookHref={site.href("book")}
            />
          ) : (
            <p className="rounded-2xl border bg-card p-6 text-sm shadow-sm">
              This link isn&apos;t valid. Please use the link from your confirmation message
              {site.theme.phone ? `, or call the clinic at ${site.theme.phone}` : ", or contact the clinic"}.
            </p>
          )}
        </div>
        <p className="mt-6 flex items-start gap-2 text-xs text-muted-foreground">
          <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          Only the date, time and doctor are shown here. Your details are protected under the Data Privacy Act of 2012
          (RA 10173).
        </p>
      </div>
    </div>
  );
}
