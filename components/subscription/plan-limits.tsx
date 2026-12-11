import Link from "next/link";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { UpgradeRequest } from "@/components/subscription/upgrade-request";
import { PLANS, formatLimit, nextPlan } from "@/lib/plans";
import { cn, formatGigabytes } from "@/lib/utils";
import type { PlanTier } from "@/types/database";

export type PlanUsage = {
  doctors: number;
  maxDoctors: number;
  staff: number;
  maxStaff: number;
  branches: number;
  maxBranches: number;
  storageUsedBytes: number;
  storageQuotaBytes: number;
};

/** What the plan includes, how much is used, and the way up when something is full. */
export function PlanLimits({
  tier,
  usage,
  canUpgrade,
  monthlyPrices,
}: {
  tier: PlanTier;
  usage: PlanUsage;
  canUpgrade: boolean;
  /** From the Control Panel price list. */
  monthlyPrices: Record<PlanTier, number>;
}) {
  const plan = PLANS[tier];
  const next = nextPlan(tier);
  const rows = [
    { label: "Doctors", used: usage.doctors, max: usage.maxDoctors, text: null },
    { label: "Front desk staff", used: usage.staff, max: usage.maxStaff, text: null },
    { label: "Branches on your website", used: usage.branches, max: usage.maxBranches, text: null },
    {
      label: "Record storage",
      used: usage.storageUsedBytes,
      max: usage.storageQuotaBytes,
      text: `${formatGigabytes(usage.storageUsedBytes)} of ${formatGigabytes(usage.storageQuotaBytes)}`,
    },
  ];
  const full = rows.filter((row) => row.max < 999 && row.used >= row.max).map((row) => row.label.toLowerCase());

  return (
    <Card id="plan-limits">
      <CardHeader>
        <CardTitle>What your plan includes</CardTitle>
        <CardDescription>
          {full.length
            ? `You've reached the ${plan.name} plan's limit for ${full.join(" and ")}.`
            : `Your ${plan.name} plan and how much of it you're using.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <ul className="grid gap-4 sm:grid-cols-2">
          {rows.map((row) => {
            const unlimited = row.max >= 999;
            const pct = unlimited ? 0 : Math.min(100, Math.round((row.used / Math.max(row.max, 1)) * 100));
            return (
              <li key={row.label} className="space-y-1.5 rounded-lg border p-4">
                <p className="text-sm text-muted-foreground">{row.label}</p>
                <p className="font-semibold tabular-nums">{row.text ?? `${row.used} of ${formatLimit(row.max)}`}</p>
                {!unlimited && (
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                    <div className={cn("h-full rounded-full", pct >= 90 ? "bg-amber-500" : "bg-primary")} style={{ width: `${pct}%` }} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        {next ? (
          <div className="rounded-lg border bg-muted/40 p-4">
            <p className="font-medium">
              {next.name} plan · ₱{monthlyPrices[next.tier].toLocaleString("en-PH")}/month
            </p>
            <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-muted-foreground">
              {next.features.map((feature) => (
                <li key={feature}>{feature}</li>
              ))}
            </ul>
            <div className="mt-4">
              {canUpgrade ? (
                <UpgradeRequest tier={next.tier} planName={next.name} />
              ) : (
                <p className="text-sm text-muted-foreground">This is the demo, so upgrades are switched off here.</p>
              )}
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">You&apos;re on our biggest plan.</p>
        )}
        <p className="text-xs text-muted-foreground">
          Need just one more seat, branch or storage?{" "}
          <Link href="/app/settings/addons" className="underline">
            Add-ons
          </Link>{" "}
          let you add a little without changing plans.
        </p>
      </CardContent>
    </Card>
  );
}
