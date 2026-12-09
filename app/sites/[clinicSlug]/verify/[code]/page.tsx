import { Suspense } from "react";
import type { Metadata } from "next";
import { BadgeCheck, ShieldAlert } from "lucide-react";

import { PageSkeleton } from "@/components/site/page-skeleton";
import { formatManilaDate } from "@/lib/format";
import { loadSite } from "@/lib/site";
import { currentTime } from "@/lib/time";
import { verifyCertificate } from "@/lib/consult/verify";

// The code in the URL is a secret: keep it out of search engines and Referer headers.
export const metadata: Metadata = {
  title: "Verify medical certificate",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function VerifyPage({ params }: PageProps<"/sites/[clinicSlug]/verify/[code]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Verify params={params} />
    </Suspense>
  );
}

async function Verify({ params }: { params: Promise<{ clinicSlug: string; code: string }> }) {
  const { clinicSlug, code } = await params;
  const site = await loadSite(clinicSlug);
  const check = await verifyCertificate(site.clinic.slug, decodeURIComponent(code), currentTime());

  return (
    <div className="bg-[var(--clinic-accent)]">
      <div className="mx-auto max-w-xl px-4 py-8 sm:px-6 sm:py-12">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Medical certificate check</h1>
        <p className="mt-1 text-muted-foreground">{site.clinic.name}</p>
        <div className="mt-6 rounded-2xl border bg-card p-6 shadow-sm">
          {check.valid ? (
            <div className="space-y-4">
              <p className="flex items-center gap-2 text-lg font-semibold text-emerald-700">
                <BadgeCheck className="size-6" aria-hidden /> Valid certificate
              </p>
              <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-2 text-sm">
                <dt className="text-muted-foreground">Issued by</dt>
                <dd className="font-medium">{check.clinicName}</dd>
                <dt className="text-muted-foreground">Doctor</dt>
                <dd>
                  {check.doctorName ?? "Attending physician"}
                  {check.specialty && <span className="block text-muted-foreground">{check.specialty}</span>}
                </dd>
                <dt className="text-muted-foreground">PRC license</dt>
                <dd>{check.prcNumber ?? "Not on file"}</dd>
                <dt className="text-muted-foreground">Patient</dt>
                <dd>{check.patientInitials || "-"}</dd>
                <dt className="text-muted-foreground">Issued on</dt>
                <dd>{check.issuedOn ? formatManilaDate(`${check.issuedOn}T00:00:00+08:00`) : "-"}</dd>
                <dt className="text-muted-foreground">Rest days</dt>
                <dd>{check.restDays != null ? `${check.restDays} day${check.restDays === 1 ? "" : "s"}` : "None stated"}</dd>
              </dl>
              <p className="text-xs text-muted-foreground">
                Compare these details with the paper certificate. For privacy (RA 10173), only the patient&apos;s
                initials are shown and the diagnosis is never displayed here.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="flex items-center gap-2 text-lg font-semibold text-destructive">
                <ShieldAlert className="size-6" aria-hidden /> Not found
              </p>
              <p className="text-sm text-muted-foreground">
                No certificate with this code was issued by {site.clinic.name}. Check the code on the certificate
                {site.theme.phone ? `, or call the clinic at ${site.theme.phone}` : ", or contact the clinic"}.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
