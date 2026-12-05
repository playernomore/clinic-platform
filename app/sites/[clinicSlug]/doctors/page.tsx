import { Suspense } from "react";
import type { Metadata } from "next";

import { CtaBand } from "@/components/site/cta-band";
import { DoctorCard } from "@/components/site/doctor-card";
import { PageSkeleton } from "@/components/site/page-skeleton";
import { PageHeading, Section } from "@/components/site/section";
import { loadSite } from "@/lib/site";

export const metadata: Metadata = { title: "Our doctors" };

export default function DoctorsPage({ params }: PageProps<"/sites/[clinicSlug]/doctors">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Doctors params={params} />
    </Suspense>
  );
}

async function Doctors({ params }: { params: Promise<{ clinicSlug: string }> }) {
  const { clinicSlug } = await params;
  const site = await loadSite(clinicSlug, "doctors");
  const { theme } = site;

  return (
    <>
      <PageHeading
        title="Our doctors"
        description="Board-certified specialists who take the time to listen. Choose your doctor when you book."
      />
      <Section title={`${theme.doctors.length} ${theme.doctors.length === 1 ? "doctor" : "doctors"} ready to help`}>
        <div className="grid gap-4 md:grid-cols-2">
          {theme.doctors.map((doctor) => (
            <DoctorCard
              key={doctor.id}
              doctor={doctor}
              branches={theme.branches}
              bookHref={`${site.href("book")}?doctor=${doctor.id}`}
            />
          ))}
        </div>
      </Section>
      <CtaBand
        bookHref={site.href("book")}
        title="Not sure who to see?"
        text="Book with any available doctor and our front desk will match you."
      />
    </>
  );
}
