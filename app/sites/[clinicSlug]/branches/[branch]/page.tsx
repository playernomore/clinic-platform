import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, MapPin, Navigation, Phone } from "lucide-react";

import { BookButton } from "@/components/site/book-button";
import { mapsHref } from "@/components/site/branch-card";
import { DoctorCard } from "@/components/site/doctor-card";
import { HoursTable } from "@/components/site/hours-table";
import { PageSkeleton } from "@/components/site/page-skeleton";
import { Section } from "@/components/site/section";
import { getSiteClinic, loadSite } from "@/lib/site";
import { displayHours, doctorsForBranch } from "@/lib/theme";

export async function generateMetadata({ params }: PageProps<"/sites/[clinicSlug]/branches/[branch]">) {
  const { clinicSlug, branch: branchId } = await params;
  const site = await getSiteClinic(clinicSlug);
  const branch = site?.theme.branches.find((item) => item.id === branchId);
  return { title: branch ? `${branch.name} branch` : "Branch" };
}

export default function BranchPage({ params }: PageProps<"/sites/[clinicSlug]/branches/[branch]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Branch params={params} />
    </Suspense>
  );
}

async function Branch({ params }: { params: Promise<{ clinicSlug: string; branch: string }> }) {
  const { clinicSlug, branch: branchId } = await params;
  const site = await loadSite(clinicSlug, "branches");
  const { theme, clinic } = site;
  const branch = theme.branches.find((item) => item.id === branchId);
  if (!branch) notFound();

  const doctors = doctorsForBranch(theme, branch.id);
  const bookHref = `${site.href("book")}?branch=${branch.id}`;

  return (
    <>
      <div className="bg-[var(--clinic-accent)]">
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
          <Link
            href={site.href("branches")}
            className="inline-flex items-center gap-1 text-sm font-medium text-[var(--clinic-primary)] hover:underline"
          >
            <ArrowLeft className="size-4" aria-hidden /> All branches
          </Link>
          <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">
            {clinic.name} · <span className="text-[var(--clinic-primary)]">{branch.name}</span>
          </h1>
          <p className="mt-3 flex gap-2 text-muted-foreground">
            <MapPin className="mt-0.5 size-5 shrink-0" aria-hidden /> {branch.address}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <BookButton href={bookHref} label={`Book at ${branch.name}`} />
            {branch.phone && (
              <a
                href={`tel:${branch.phone.replace(/[^\d+]/g, "")}`}
                className="inline-flex h-11 items-center gap-2 rounded-md border bg-background px-5 font-medium hover:bg-muted"
              >
                <Phone className="size-4" aria-hidden /> {branch.phone}
              </a>
            )}
            <a
              href={mapsHref(`${clinic.name} ${branch.address}`)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-11 items-center gap-2 rounded-md border bg-background px-5 font-medium hover:bg-muted"
            >
              <Navigation className="size-4" aria-hidden /> Directions
            </a>
          </div>
        </div>
      </div>

      <Section title={`Doctors at ${branch.name}`}>
        <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
          <div className="grid gap-4 md:grid-cols-2">
            {doctors.map((doctor) => (
              <DoctorCard
                key={doctor.id}
                doctor={doctor}
                branches={[]}
                bookHref={`${bookHref}&doctor=${doctor.id}`}
              />
            ))}
          </div>
          <HoursTable rows={displayHours(theme, branch.id)} title={`${branch.name} hours`} />
        </div>
      </Section>
    </>
  );
}
