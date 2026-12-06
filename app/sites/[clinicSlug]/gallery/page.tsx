import { Suspense } from "react";
import type { Metadata } from "next";

import { CtaBand } from "@/components/site/cta-band";
import { GalleryGrid } from "@/components/site/gallery-grid";
import { PageSkeleton } from "@/components/site/page-skeleton";
import { PageHeading, Section } from "@/components/site/section";
import { loadSite } from "@/lib/site";

export const metadata: Metadata = { title: "Gallery" };

export default function GalleryPage({ params }: PageProps<"/sites/[clinicSlug]/gallery">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Gallery params={params} />
    </Suspense>
  );
}

async function Gallery({ params }: { params: Promise<{ clinicSlug: string }> }) {
  const { clinicSlug } = await params;
  const site = await loadSite(clinicSlug, "gallery");

  return (
    <>
      <PageHeading title="Gallery" description={`A look inside ${site.clinic.name}.`} />
      <Section title="Our clinic">
        {site.theme.gallery.length ? (
          <GalleryGrid items={site.theme.gallery} clinicName={site.clinic.name} />
        ) : (
          <p className="text-muted-foreground">Photos coming soon.</p>
        )}
      </Section>
      <CtaBand bookHref={site.href("book")} title="See you soon" text="Book your visit online." />
    </>
  );
}
