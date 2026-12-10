import { Suspense } from "react";
import type { Metadata } from "next";

import { QuoteBuilder } from "@/components/admin/quote-builder";
import { Card, CardContent } from "@/components/ui/card";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { listClinics } from "@/lib/admin/data";
import { listLeads } from "@/lib/admin/leads";
import { currentTime } from "@/lib/time";

export const metadata: Metadata = { title: "New quote · VELTY Solutions Control Panel" };

export default function NewQuotePage({ searchParams }: PageProps<"/admin/quotes/new">) {
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">New quote</h1>
        <p className="mt-1 text-muted-foreground">Starts with the five Done-For-You services. Remove what the clinic doesn&apos;t need.</p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <Builder searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Builder({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requirePlatformAdmin();
  const [clinics, leads, query] = await Promise.all([listClinics(admin, currentTime()), listLeads(admin), searchParams]);
  const clinicId = typeof query.clinic === "string" && clinics.some((c) => c.id === query.clinic) ? query.clinic : null;
  return (
    <Card>
      <CardContent className="pt-6">
        <QuoteBuilder
          clinics={clinics.map((c) => ({ id: c.id, name: c.name }))}
          leads={leads.filter((l) => l.status !== "lost" && l.status !== "won").map((l) => ({ id: l.id, name: `${l.clinic_name} (${l.name})` }))}
          initialClinicId={clinicId}
        />
      </CardContent>
    </Card>
  );
}
