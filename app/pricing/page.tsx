import type { Metadata } from "next";
import Link from "next/link";
import { Check, ClipboardList, Globe } from "lucide-react";

import { Limit, Logo, SectionHeading } from "@/components/marketing/shared";
import { Button } from "@/components/ui/button";
import { BRAND } from "@/lib/brand";
import { PRICING_NOTES, SALES_ADDONS } from "@/lib/marketing/content";
import { DEMO_SLUGS, PLAN_LIST, formatLimit } from "@/lib/plans";
import { isDemoModeEnabled } from "@/lib/tenant";
import { cn, formatGigabytes, formatPeso } from "@/lib/utils";

/**
 * Packages, prices and add-ons. Not linked from the public sales page and
 * kept out of search engines: the sales team sends this link to clinics
 * after their demo.
 */
/** ?demo=off makes proxy.ts drop any demo clinic, so "/" shows the sales page. */
const HOME = "/?demo=off";

export const metadata: Metadata = {
  title: `Packages & pricing — ${BRAND.product}`,
  robots: { index: false, follow: false, nocache: true },
};

export default function PricingPage() {
  const demoMode = isDemoModeEnabled();

  return (
    <div className="flex-1 bg-white pb-28 text-slate-900">
      <header className="border-b">
        <div className="mx-auto flex max-w-6xl items-center gap-4 px-6 py-3">
          <Link href={HOME} prefetch={false} aria-label={`${BRAND.product} home`}>
            <Logo />
          </Link>
          <span className="text-sm text-slate-500">Packages &amp; pricing</span>
          <Button asChild size="sm" className="ml-auto bg-teal-600 hover:bg-teal-700">
            <Link href={`${HOME}#book-demo`} prefetch={false}>Talk to us</Link>
          </Button>
        </div>
      </header>

      <main>
        <div className="mx-auto max-w-6xl px-6 pt-10">
          <p className="rounded-lg bg-teal-50 px-4 py-3 text-sm text-teal-900">
            Thank you for your time with {BRAND.product}. Here are the packages and prices we discussed in your demo.
          </p>
        </div>
        {/* Packages */}
        <section id="packages" className="mx-auto max-w-6xl scroll-mt-20 px-6 py-16 md:py-20">
          <SectionHeading
            eyebrow="Packages"
            title="Pick the package that fits your clinic today"
            text="No contract and cancel anytime. Pay monthly or yearly (save 15%). 14-day free trial, ₱0 setup, and you can upgrade any time."
          />
          <div className="mt-12 grid gap-6 lg:grid-cols-3">
            {PLAN_LIST.map((plan) => {
              const featured = plan.tier === "B";
              return (
                <div
                  key={plan.tier}
                  className={cn(
                    "relative flex flex-col rounded-2xl border bg-white p-6",
                    featured && "border-teal-600 shadow-lg ring-1 ring-teal-600",
                  )}
                >
                  {featured && (
                    <span className="absolute -top-3 left-6 rounded-full bg-teal-600 px-3 py-0.5 text-xs font-semibold text-white">
                      Most popular
                    </span>
                  )}
                  <p className="text-sm font-medium text-slate-500">Package {plan.tier}</p>
                  <h3 className="text-xl font-bold">{plan.name}</h3>
                  <p className="mt-4 text-4xl font-bold">
                    {formatPeso(plan.launchPricePhp)}
                    <span className="text-base font-normal text-slate-500">/mo</span>
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    or {formatPeso(plan.annualPricePhp)}/mo billed yearly (save 15%)
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {formatPeso(plan.setupFeePhp)} setup · {plan.term}
                  </p>
                  <dl className="mt-5 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 text-xs">
                    <Limit label="Doctors" value={formatLimit(plan.maxDoctors)} />
                    <Limit label="Staff" value={formatLimit(plan.maxStaff)} />
                    <Limit label="Branches" value={plan.branches.replace(/ branch(es)?$/, "")} />
                    <Limit
                      label="Storage"
                      value={`${formatGigabytes(plan.storageQuotaBytes)}${plan.tier === "C" ? "+" : ""}`}
                    />
                  </dl>
                  <ul className="mt-5 flex-1 space-y-2 text-sm">
                    {plan.features.map((feature) => (
                      <li key={feature} className="flex gap-2">
                        <Check className="mt-0.5 size-4 shrink-0 text-teal-600" aria-hidden />
                        {feature}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-6 grid gap-2">
                    <Button asChild className={featured ? "bg-teal-600 hover:bg-teal-700" : ""} variant={featured ? "default" : "outline"}>
                      <Link href={`${HOME}#book-demo`} prefetch={false}>Talk to us</Link>
                    </Button>
                    {demoMode && (
                      <Button asChild variant="ghost" size="sm">
                        {/* Full page load so proxy.ts can switch the tenant. */}
                        <a href={`/?demo=${DEMO_SLUGS[plan.tier]}`}>See the Package {plan.tier} demo</a>
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Add-ons */}
        <section id="add-ons" className="scroll-mt-20 border-y bg-slate-50">
          <div className="mx-auto max-w-6xl px-6 py-16">
            <SectionHeading
              eyebrow="Add-ons"
              title="Pay only for the extras you use"
              text="Add-ons work with every package, Package C included, and can be switched on or off anytime."
            />
            <div className="mt-10 grid gap-6 md:grid-cols-3">
              {SALES_ADDONS.map((addon) => (
                <div key={addon.key} className="rounded-xl border bg-white p-5">
                  <h3 className="font-semibold">{addon.name}</h3>
                  <p className="mt-3 text-2xl font-bold">
                    {addon.price} <span className="text-sm font-normal text-slate-500">{addon.unit}</span>
                  </p>
                  <p className="mt-2 text-sm text-slate-600">{addon.blurb}</p>
                </div>
              ))}
            </div>
            <ul className="mt-4 space-y-1 text-xs text-slate-500">
              {PRICING_NOTES.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          </div>
        </section>

        {/* Live demo */}
        {demoMode && (
          <section id="live-demo" className="mx-auto max-w-6xl scroll-mt-20 px-6 py-16 md:py-20">
            <SectionHeading
              eyebrow="Live demo"
              title="Explore the demo clinics again"
              text="Three sample clinics with fictional patients. Open the public website a patient sees, or sign in to the staff app as the owner, doctor or secretary."
            />
            <div className="mt-10 grid gap-6 md:grid-cols-3">
              {PLAN_LIST.map((plan) => (
                <div key={plan.tier} className="rounded-xl border p-5">
                  <p className="text-sm text-slate-500">Package {plan.tier}</p>
                  <h3 className="font-semibold">{plan.name} demo</h3>
                  <div className="mt-4 grid gap-2">
                    <Button asChild variant="outline" className="justify-start">
                      <a href={`/?demo=${DEMO_SLUGS[plan.tier]}`}>
                        <Globe className="size-4" aria-hidden /> Clinic website & booking
                      </a>
                    </Button>
                    <Button asChild variant="outline" className="justify-start">
                      <a href={`/login?demo=${DEMO_SLUGS[plan.tier]}`}>
                        <ClipboardList className="size-4" aria-hidden /> Staff app: queue & charts
                      </a>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-4 text-xs text-slate-500">
              Use the floating Sales demo bar at the bottom to switch packages, or its exit button to come back to the main site.
            </p>
          </section>
        )}

      </main>
    </div>
  );
}
