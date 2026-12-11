import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";

import { SetupWizard } from "@/components/setup/setup-wizard";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getSetupProgress } from "@/lib/setup/data";
import { isSetupStepId, simpleHours } from "@/lib/setup/steps";
import { requireStaffContext } from "@/lib/staff/context";
import { describeSchedule } from "@/lib/theme";

export const metadata: Metadata = { title: "Set up your clinic" };

export default function SetupPage({ searchParams }: PageProps<"/app/setup">) {
  return (
    <div className="mx-auto max-w-3xl">
      <Suspense fallback={<p className="text-muted-foreground">Loading setup…</p>}>
        <Setup searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Setup({ searchParams }: { searchParams: PageProps<"/app/setup">["searchParams"] }) {
  const ctx = await requireStaffContext();
  const params = await searchParams;

  if (ctx.role !== "owner") {
    return (
      <Card>
        <CardContent className="space-y-4 pt-6 text-sm text-muted-foreground">
          <p>The clinic owner sets up the clinic. You can start using the queue and patient records now.</p>
          <Button asChild>
            <Link href="/app">Go to dashboard</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const progress = await getSetupProgress(ctx);
  const theme = ctx.theme;
  const requested = Array.isArray(params.step) ? params.step[0] : params.step;
  const doctor = theme.doctors[0];
  const days = [...new Set(theme.schedule.map((window) => window.day))].sort((a, b) => a - b);

  return (
    <SetupWizard
      steps={progress.steps}
      startAt={isSetupStepId(requested) ? requested : progress.next}
      welcome={params.welcome === "trial"}
      clinicName={ctx.clinic.name}
      siteUrl={`/sites/${ctx.clinic.slug}`}
      details={{
        specialty: theme.specialty ?? "",
        phone: theme.phone ?? "",
        email: theme.email ?? "",
        address: theme.address ?? theme.branches[0]?.address ?? "",
        city: theme.city ?? "",
      }}
      schedule={{
        doctorName: doctor?.name ?? "",
        doctorTitle: doctor?.title ?? "",
        slotMinutes: theme.slotMinutes,
        simple: simpleHours(theme.schedule),
        fallback: {
          days: days.length ? days : [1, 2, 3, 4, 5],
          open: theme.schedule[0]?.open ?? "09:00",
          close: theme.schedule[0]?.close ?? "17:00",
        },
        summary: describeSchedule(theme.schedule),
      }}
      walkIn={{ branch: theme.branches[0]?.name ?? null }}
    />
  );
}
