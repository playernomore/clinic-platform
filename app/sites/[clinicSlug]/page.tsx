import { Suspense } from "react";
import type { CSSProperties } from "react";
import { notFound } from "next/navigation";
import { CalendarCheck, Clock, MapPin, ShieldCheck, Stethoscope } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getPublicClinicBySlug } from "@/lib/clinic-directory";
import { PLANS } from "@/lib/plans";
import { parseThemeConfig } from "@/lib/theme";

/**
 * Public clinic website. Sprint 1 placeholder: proves tenant routing and
 * theme_config; Sprint 2 builds the full site and booking flow.
 */
export default function ClinicSitePage({ params }: PageProps<"/sites/[clinicSlug]">) {
  return (
    <Suspense fallback={<SiteSkeleton />}>
      <ClinicSite params={params} />
    </Suspense>
  );
}

async function ClinicSite({ params }: { params: Promise<{ clinicSlug: string }> }) {
  const { clinicSlug } = await params;
  const clinic = await getPublicClinicBySlug(clinicSlug);
  if (!clinic) notFound();

  const theme = parseThemeConfig(clinic.theme_config);
  const plan = PLANS[clinic.plan_tier];
  const style = {
    "--clinic-primary": theme.primaryColor,
    "--clinic-accent": theme.accentColor,
  } as CSSProperties;

  return (
    <main style={style} className="flex-1 pb-32">
      <section className="bg-[var(--clinic-accent)]">
        <div className="mx-auto max-w-5xl px-6 py-16">
          <Badge
            className="bg-[var(--clinic-primary)] text-white"
            title="Shown for the sales demo"
          >
            Package {plan.tier} · {plan.name}
          </Badge>
          <h1 className="mt-4 text-4xl font-bold tracking-tight text-[var(--clinic-primary)] sm:text-5xl">
            {clinic.name}
          </h1>
          {theme.specialty && <p className="mt-2 text-lg font-medium">{theme.specialty}</p>}
          {theme.tagline && <p className="mt-3 max-w-2xl text-muted-foreground">{theme.tagline}</p>}
          <Button
            className="mt-8 bg-[var(--clinic-primary)] hover:bg-[var(--clinic-primary)]/90"
            size="lg"
            disabled
            title="Online booking arrives in Sprint 2"
          >
            <CalendarCheck /> Book an appointment
          </Button>
        </div>
      </section>

      <section className="mx-auto grid max-w-5xl gap-6 px-6 py-12 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Stethoscope className="size-5" aria-hidden /> Our doctors
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2">
              {theme.doctors.map((doctor) => (
                <li key={doctor.name}>
                  <span className="font-medium">{doctor.name}</span>
                  <span className="block text-sm text-muted-foreground">{doctor.title}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Clock className="size-5" aria-hidden /> Clinic hours
            </CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              {theme.hours.map((row) => (
                <div key={row.days} className="contents">
                  <dt className="font-medium">{row.days}</dt>
                  <dd className="text-muted-foreground">{row.time}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="size-5" aria-hidden /> Accepted HMOs
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {theme.hmos.map((hmo) => (
              <Badge key={hmo} variant="outline">
                {hmo}
              </Badge>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MapPin className="size-5" aria-hidden />{" "}
              {theme.branches.length > 1 ? "Branches" : "Location"}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-1 text-sm">
              {theme.branches.map((branch) => (
                <li key={branch.name}>
                  <span className="font-medium">{branch.name}</span>
                  <span className="text-muted-foreground"> · {branch.address}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}

function SiteSkeleton() {
  return (
    <main className="flex-1">
      <div className="mx-auto max-w-5xl animate-pulse px-6 py-16">
        <div className="h-6 w-40 rounded bg-muted" />
        <div className="mt-4 h-12 w-2/3 rounded bg-muted" />
        <div className="mt-4 h-5 w-1/2 rounded bg-muted" />
      </div>
    </main>
  );
}
