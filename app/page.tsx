import Link from "next/link";
import { Check } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DEMO_SLUGS, PLAN_LIST, formatLimit } from "@/lib/plans";
import { formatGigabytes, formatPeso } from "@/lib/utils";

export default function PlatformHome() {
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-6 pt-16 pb-32">
      <header className="flex items-center justify-between">
        <span className="text-lg font-bold">ClinicSuite PH</span>
        <Button asChild variant="outline" size="sm">
          <Link href="/login">Clinic staff login</Link>
        </Button>
      </header>

      <section className="mt-16 max-w-3xl">
        <Badge variant="secondary">Built for independent Philippine clinics</Badge>
        <h1 className="mt-4 text-4xl font-bold tracking-tight sm:text-5xl">
          Your clinic website, online booking and patient records in one place.
        </h1>
        <p className="mt-4 text-lg text-muted-foreground">
          For OB-GYN, pediatric, dental, specialty and polyclinics. Live waiting-room queues,
          digital charts and RA 10173-compliant record storage, with ₱0 setup.
        </p>
      </section>

      <section className="mt-16 grid gap-6 md:grid-cols-3">
        {PLAN_LIST.map((plan) => (
          <Card key={plan.tier} className={plan.tier === "B" ? "border-primary shadow-md" : ""}>
            <CardHeader>
              <CardDescription>Package {plan.tier}</CardDescription>
              <CardTitle className="text-xl">{plan.name}</CardTitle>
              <p className="mt-2 text-3xl font-bold">
                {formatPeso(plan.launchPricePhp)}
                <span className="text-sm font-normal text-muted-foreground">/mo</span>
              </p>
              <p className="text-xs text-muted-foreground">
                Launch price · regular {formatPeso(plan.regularPricePhp)}/mo · {plan.term}
              </p>
            </CardHeader>
            <CardContent className="flex-1 space-y-4 text-sm">
              <p className="text-muted-foreground">
                {formatLimit(plan.maxDoctors)} doctor{plan.maxDoctors === 1 ? "" : "s"} ·{" "}
                {formatLimit(plan.maxStaff)} staff · {plan.branches} ·{" "}
                {formatGigabytes(plan.storageQuotaBytes)}
                {plan.tier === "C" ? "+" : ""} storage
              </p>
              <ul className="space-y-2">
                {plan.features.map((feature) => (
                  <li key={feature} className="flex gap-2">
                    <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                    {feature}
                  </li>
                ))}
              </ul>
            </CardContent>
            <CardFooter>
              <Button asChild className="w-full" variant={plan.tier === "B" ? "default" : "outline"}>
                {/* Full page load so proxy.ts can switch the tenant. */}
                <a href={`/?demo=${DEMO_SLUGS[plan.tier]}`}>See the live demo</a>
              </Button>
            </CardFooter>
          </Card>
        ))}
      </section>
    </main>
  );
}
