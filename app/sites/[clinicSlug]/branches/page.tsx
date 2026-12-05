import { Suspense } from "react";
import type { Metadata } from "next";

import { BranchCard } from "@/components/site/branch-card";
import { PageSkeleton } from "@/components/site/page-skeleton";
import { PageHeading, Section } from "@/components/site/section";
import { loadSite } from "@/lib/site";
import { displayHours, doctorsForBranch } from "@/lib/theme";

export const metadata: Metadata = { title: "Branches" };

export default function BranchesPage({ params }: PageProps<"/sites/[clinicSlug]/branches">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Branches params={params} />
    </Suspense>
  );
}

async function Branches({ params }: { params: Promise<{ clinicSlug: string }> }) {
  const { clinicSlug } = await params;
  const site = await loadSite(clinicSlug, "branches");
  const { theme } = site;

  return (
    <>
      <PageHeading
        title="Our branches"
        description="Visit any branch. Your records, prescriptions and results follow you everywhere."
      />
      <Section title={`${theme.branches.length} locations`}>
        <div className="grid gap-4 md:grid-cols-3">
          {theme.branches.map((branch) => (
            <BranchCard
              key={branch.id}
              branch={branch}
              hours={displayHours(theme, branch.id)}
              doctors={doctorsForBranch(theme, branch.id)}
              detailHref={site.href(`branches/${branch.id}`)}
              bookHref={`${site.href("book")}?branch=${branch.id}`}
            />
          ))}
        </div>
      </Section>
    </>
  );
}
