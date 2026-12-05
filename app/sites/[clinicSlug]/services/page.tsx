import { Suspense } from "react";
import type { Metadata } from "next";

import { CtaBand } from "@/components/site/cta-band";
import { HmoList } from "@/components/site/hmo-list";
import { PageSkeleton } from "@/components/site/page-skeleton";
import { PageHeading, Section } from "@/components/site/section";
import { ServiceList } from "@/components/site/service-list";
import { loadSite } from "@/lib/site";

export const metadata: Metadata = { title: "Services" };

export default function ServicesPage({ params }: PageProps<"/sites/[clinicSlug]/services">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Services params={params} />
    </Suspense>
  );
}

async function Services({ params }: { params: Promise<{ clinicSlug: string }> }) {
  const { clinicSlug } = await params;
  const site = await loadSite(clinicSlug, "services");
  const { theme } = site;

  return (
    <>
      <PageHeading title="Services" description={theme.specialty ? `${theme.specialty} care for the whole family.` : null} />
      <Section title="What we offer">
        <ServiceList services={theme.services} />
      </Section>
      <Section title="Paying for your visit" tinted>
        <HmoList hmos={theme.hmos} />
      </Section>
      <CtaBand bookHref={site.href("book")} title="Ready for your visit?" text="Book online in under a minute." />
    </>
  );
}
