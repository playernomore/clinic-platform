import { Suspense } from "react";
import type { Metadata } from "next";
import { Mail, MapPin, Navigation, Phone } from "lucide-react";

import { BranchCard, mapsHref } from "@/components/site/branch-card";
import { HmoList } from "@/components/site/hmo-list";
import { HoursTable } from "@/components/site/hours-table";
import { PageSkeleton } from "@/components/site/page-skeleton";
import { PageHeading, Section } from "@/components/site/section";
import { loadSite } from "@/lib/site";
import { hasPage } from "@/lib/site-pages";
import { displayHours, doctorsForBranch } from "@/lib/theme";

export const metadata: Metadata = { title: "Contact" };

export default function ContactPage({ params }: PageProps<"/sites/[clinicSlug]/contact">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Contact params={params} />
    </Suspense>
  );
}

async function Contact({ params }: { params: Promise<{ clinicSlug: string }> }) {
  const { clinicSlug } = await params;
  const site = await loadSite(clinicSlug, "contact");
  const { theme, clinic } = site;
  const address = theme.address ?? theme.city;
  const branchPages = hasPage(clinic.plan_tier, "branches");

  return (
    <>
      <PageHeading title="Contact us" description="Call, message or drop by. For appointments, booking online is fastest." />
      <Section title="Get in touch">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border bg-card p-5 shadow-sm">
            <ul className="space-y-4">
              {address && (
                <li className="flex gap-3">
                  <MapPin className="mt-0.5 size-5 shrink-0 text-[var(--clinic-primary)]" aria-hidden />
                  <div>
                    <p className="font-medium">{address}</p>
                    <a
                      href={mapsHref(`${clinic.name} ${address}`)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-sm font-medium text-[var(--clinic-primary)] hover:underline"
                    >
                      <Navigation className="size-3.5" aria-hidden /> Get directions
                    </a>
                  </div>
                </li>
              )}
              {theme.phone && (
                <li className="flex gap-3">
                  <Phone className="mt-0.5 size-5 shrink-0 text-[var(--clinic-primary)]" aria-hidden />
                  <a href={`tel:${theme.phone.replace(/[^\d+]/g, "")}`} className="font-medium hover:underline">
                    {theme.phone}
                  </a>
                </li>
              )}
              {theme.email && (
                <li className="flex gap-3">
                  <Mail className="mt-0.5 size-5 shrink-0 text-[var(--clinic-primary)]" aria-hidden />
                  <a href={`mailto:${theme.email}`} className="font-medium hover:underline">
                    {theme.email}
                  </a>
                </li>
              )}
            </ul>
          </div>
          <HoursTable rows={displayHours(theme)} />
        </div>
      </Section>

      {theme.branches.length > 1 && (
        <Section title="Our branches" tinted>
          <div className="grid gap-4 md:grid-cols-3">
            {theme.branches.map((branch) => (
              <BranchCard
                key={branch.id}
                branch={branch}
                hours={displayHours(theme, branch.id)}
                doctors={doctorsForBranch(theme, branch.id)}
                detailHref={branchPages ? site.href(`branches/${branch.id}`) : undefined}
                bookHref={`${site.href("book")}?branch=${branch.id}`}
              />
            ))}
          </div>
        </Section>
      )}

      <Section title="HMOs & discounts">
        <HmoList hmos={theme.hmos} />
      </Section>
    </>
  );
}
