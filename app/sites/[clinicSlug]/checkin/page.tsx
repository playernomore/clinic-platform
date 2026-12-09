import { Suspense } from "react";
import type { Metadata } from "next";
import { Lock } from "lucide-react";

import { PageSkeleton } from "@/components/site/page-skeleton";
import { turnstileSiteKey } from "@/lib/security/turnstile";
import { loadSite } from "@/lib/site";
import { CheckInForm } from "./checkin-form";

export const metadata: Metadata = {
  title: "Check in",
  robots: { index: false, follow: false },
};

export default function CheckInPage({ params, searchParams }: PageProps<"/sites/[clinicSlug]/checkin">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CheckIn params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function CheckIn({
  params,
  searchParams,
}: {
  params: Promise<{ clinicSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ clinicSlug }, query] = await Promise.all([params, searchParams]);
  const site = await loadSite(clinicSlug);
  const branches = site.theme.branches.map((branch) => branch.name);
  const requested = typeof query.branch === "string" ? query.branch : "";
  const branch = branches.includes(requested) ? requested : branches.length === 1 ? branches[0] : "";

  return (
    <div className="bg-[var(--clinic-accent)]">
      <div className="mx-auto max-w-md px-4 py-8 sm:py-12">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Check in</h1>
        <p className="mt-1 text-muted-foreground">
          {site.clinic.name}
          {branch && branches.length > 1 ? ` · ${branch}` : ""}
        </p>
        <div className="mt-6">
          {site.clinic.status === "active" ? (
            <CheckInForm
              slug={site.clinic.slug}
              branches={branches}
              defaultBranch={branch}
              selfWalkIns={site.theme.selfWalkIns}
              turnstileSiteKey={turnstileSiteKey()}
            />
          ) : (
            <p className="rounded-2xl border bg-card p-6 text-sm shadow-sm">Please check in at the front desk.</p>
          )}
        </div>
        <p className="mt-6 flex items-start gap-2 text-xs text-muted-foreground">
          <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          Your name and number are used only to find your visit and call you in. Protected under the Data Privacy Act of
          2012 (RA 10173).
        </p>
      </div>
    </div>
  );
}
