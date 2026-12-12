import { Suspense } from "react";
import type { Metadata } from "next";
import { io } from "next/cache";
import { Lock } from "lucide-react";

import { PageSkeleton } from "@/components/site/page-skeleton";
import { turnstileSiteKey } from "@/lib/security/turnstile";
import { loadSite } from "@/lib/site";
import { getPublicVideoInfo } from "@/lib/video/public";
import { OnlineDoctors } from "./online-doctors";

export const metadata: Metadata = { title: "See a doctor online" };

export default function OnlinePage({ params, searchParams }: PageProps<"/sites/[clinicSlug]/online">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Online params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Online({
  params,
  searchParams,
}: {
  params: Promise<{ clinicSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ clinicSlug }, query] = await Promise.all([params, searchParams]);
  const site = await loadSite(clinicSlug);
  await io();
  const info = await getPublicVideoInfo(site.clinic.slug);

  return (
    <div className="bg-[var(--clinic-accent)]">
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">See a doctor online</h1>
        <p className="mt-1 text-muted-foreground">
          {site.clinic.name} · video consultation from your phone or computer. Pick a doctor who is online now.
        </p>
        <div className="mt-6">
          <OnlineDoctors
            slug={site.clinic.slug}
            clinicName={site.clinic.name}
            bookHref={site.href("book")}
            initial={info}
            turnstileSiteKey={turnstileSiteKey()}
            cancelled={query.cancelled === "1"}
          />
        </div>
        <p className="mt-6 flex items-start gap-2 text-xs text-muted-foreground">
          <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          Calls are private and never recorded. Your details are shared only with this clinic and protected under the
          Data Privacy Act of 2012 (RA 10173).
        </p>
      </div>
    </div>
  );
}
