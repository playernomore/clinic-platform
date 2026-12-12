"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, LogOut, Presentation } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { trialSignupHref } from "@/lib/demo/trial-link";
import { DEMO_SLUGS, PLAN_LIST, formatLimit } from "@/lib/plans";
import { cn, formatGigabytes, formatPeso } from "@/lib/utils";

type Props = {
  /** The tenant slug currently shown, if any. */
  activeSlug: string | null;
  /** Length of the free trial, shown under the package details. */
  trialDays: number;
};

/**
 * Floating sales bar that switches the live demo between Package A, B and C.
 * It navigates to the current path with ?demo=<slug>; proxy.ts stores the
 * choice in a cookie, so both the public site and /app follow it.
 * "Start free trial" leaves the demo for the real sign-up page, with the
 * package being shown preselected; nothing from the demo is carried over.
 */
export function SalesDemoBar({ activeSlug, trialDays }: Props) {
  const [expanded, setExpanded] = useState(false);
  const activePlan = PLAN_LIST.find((plan) => DEMO_SLUGS[plan.tier] === activeSlug) ?? null;
  const trialHref = trialSignupHref(activePlan?.tier);

  function switchTo(value: string) {
    const url = new URL(window.location.href);
    url.searchParams.set("demo", value);
    window.location.assign(url.toString());
  }

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-4">
      <div className="pointer-events-auto w-full max-w-3xl rounded-2xl border bg-background/95 shadow-xl backdrop-blur">
        <div className="flex flex-wrap items-center gap-2 p-2 sm:flex-nowrap">
          <span className="flex items-center gap-1.5 px-2 text-xs font-semibold text-muted-foreground">
            <Presentation className="size-4" aria-hidden />
            Demo Sandbox — Sample Data Only
          </span>

          <div className="flex flex-1 gap-1" role="group" aria-label="Switch demo package">
            {PLAN_LIST.map((plan) => {
              const isActive = activePlan?.tier === plan.tier;
              return (
                <Button
                  key={plan.tier}
                  size="sm"
                  variant={isActive ? "default" : "outline"}
                  aria-pressed={isActive}
                  className="flex-1"
                  onClick={() => switchTo(DEMO_SLUGS[plan.tier])}
                >
                  <span className="font-bold">{plan.tier}</span>
                  <span className="hidden sm:inline">{plan.name}</span>
                </Button>
              );
            })}
          </div>

          <Button
            size="icon"
            variant="ghost"
            aria-label={expanded ? "Hide package details" : "Show package details"}
            aria-expanded={expanded}
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? <ChevronDown /> : <ChevronUp />}
          </Button>
          {activeSlug && (
            <Button
              size="icon"
              variant="ghost"
              aria-label="Exit demo"
              title="Exit demo"
              onClick={() => switchTo("off")}
            >
              <LogOut />
            </Button>
          )}
          <Button asChild size="sm" className="w-full sm:w-auto">
            <a href={trialHref}>Start free trial</a>
          </Button>
        </div>

        {expanded && (
          <div className="border-t p-4 text-sm">
            {activePlan ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <div className="flex items-center gap-2">
                    <Badge>Package {activePlan.tier}</Badge>
                    <span className="font-semibold">{activePlan.name}</span>
                  </div>
                  <p className="mt-2 text-2xl font-bold">
                    {formatPeso(activePlan.launchPricePhp)}
                    <span className="text-sm font-normal text-muted-foreground">/mo</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatPeso(activePlan.annualPricePhp)}/mo yearly ·{" "}
                    {formatPeso(activePlan.setupFeePhp)} setup · {activePlan.term}
                  </p>
                  <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                    <dt className="text-muted-foreground">Doctors</dt>
                    <dd>{formatLimit(activePlan.maxDoctors)}</dd>
                    <dt className="text-muted-foreground">Staff</dt>
                    <dd>{formatLimit(activePlan.maxStaff)}</dd>
                    <dt className="text-muted-foreground">Branches</dt>
                    <dd>{activePlan.branches}</dd>
                    <dt className="text-muted-foreground">Storage</dt>
                    <dd>
                      {formatGigabytes(activePlan.storageQuotaBytes)}
                      {activePlan.tier === "C" ? "+" : ""}
                    </dd>
                  </dl>
                </div>
                <ul className="space-y-1.5">
                  {activePlan.features.map((feature) => (
                    <li key={feature} className="flex gap-2">
                      <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full bg-primary")} />
                      {feature}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-muted-foreground">
                Pick Package A, B or C to load its demo clinic.
              </p>
            )}
            <p className="mt-4 border-t pt-3 text-xs text-muted-foreground">
              Every package starts with a {trialDays}-day free trial. No credit card.{" "}
              <a href={trialHref} className="font-medium text-foreground underline underline-offset-4">
                {activePlan ? `Start free trial on Package ${activePlan.tier}` : "Start free trial"}
              </a>
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
