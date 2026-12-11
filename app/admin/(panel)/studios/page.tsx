import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Camera, HardDrive, Hourglass, PauseCircle, Wallet } from "lucide-react";

import { ProductHeader } from "@/components/admin/product-header";
import { StudioStatusBadge } from "@/components/admin/studio-status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { STUDIO_PLANS, isStudioConnected, listControlStudios } from "@/lib/products/studio";
import { currentTime } from "@/lib/time";
import { cn, formatGigabytes, formatPeso } from "@/lib/utils";
import { getPriceList } from "@/lib/prices";

export const metadata: Metadata = { title: "VELTYStudio · VELTY Solutions Control Panel" };

export default function AdminStudiosPage() {
  return (
    <div className="space-y-6">
      <ProductHeader
        product="studio"
        active="list"
        description="Every studio on VELTYStudio: package, seats, storage, trial and status. Read live from VELTYStudio."
        status={isStudioConnected() ? { label: "Connected", tone: "ok" } : { label: "Not connected", tone: "warn" }}
      />
      <Suspense fallback={<p className="text-muted-foreground">Loading studios…</p>}>
        <StudioTable />
      </Suspense>
    </div>
  );
}

async function StudioTable() {
  const admin = await requirePlatformAdmin();
  const prices = await getPriceList();
  if (!isStudioConnected()) return <NotConnected />;
  const result = await listControlStudios(admin);
  if (!result.ok) {
    return (
      <Card className="border-destructive/40">
        <CardContent className="py-6 text-sm">{result.message}</CardContent>
      </Card>
    );
  }
  const now = currentTime();
  const studios = result.data;
  const trials = studios.filter((studio) => studio.trial_ends_at);
  const suspended = studios.filter((studio) => studio.status === "suspended");
  const paying = studios.filter((studio) => studio.status === "active" && !studio.trial_ends_at);
  const monthly = paying.reduce((sum, studio) => sum + prices.studio[studio.plan_tier].monthly, 0);
  const storage = studios.reduce((sum, studio) => sum + studio.storage_used_bytes, 0);

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Stat icon={<Camera className="size-4" aria-hidden />} label="Studios" value={String(studios.length)} />
        <Stat icon={<PauseCircle className="size-4" aria-hidden />} label="Suspended" value={String(suspended.length)} />
        <Stat icon={<Hourglass className="size-4" aria-hidden />} label="Free trials" value={String(trials.length)} />
        <Stat
          icon={<Wallet className="size-4" aria-hidden />}
          label="Monthly fees (launch prices, paid)"
          value={formatPeso(monthly)}
        />
        <Stat icon={<HardDrive className="size-4" aria-hidden />} label="Storage used" value={formatGigabytes(storage)} />
      </div>

      <Card className="gap-0 py-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground uppercase">
              <tr>
                <th className="px-4 py-3 font-medium">Studio</th>
                <th className="px-4 py-3 font-medium">Package</th>
                <th className="px-4 py-3 font-medium">Photographers</th>
                <th className="px-4 py-3 font-medium">Staff</th>
                <th className="px-4 py-3 font-medium">Storage</th>
                <th className="px-4 py-3 font-medium">SMS</th>
                <th className="px-4 py-3 font-medium">Reports</th>
                <th className="px-4 py-3 font-medium">Billing</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {studios.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-4 py-6 text-center text-muted-foreground">
                    No studios yet.
                  </td>
                </tr>
              )}
              {studios.map((studio) => {
                const plan = STUDIO_PLANS[studio.plan_tier];
                const pct = studio.storage_quota_bytes ? Math.round((studio.storage_used_bytes / studio.storage_quota_bytes) * 100) : 0;
                return (
                  <tr key={studio.id} className="border-b last:border-0 hover:bg-muted/30">
                    <td className="px-4 py-3">
                      <Link href={`/admin/studios/${studio.id}`} className="font-medium hover:underline">
                        {studio.name}
                      </Link>
                      <p className="text-xs text-muted-foreground">{studio.custom_domain ?? studio.slug}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-medium">{studio.plan_tier}</span>{" "}
                      <span className="text-muted-foreground">· {plan.name}</span>
                      <p className="text-xs text-muted-foreground">{formatPeso(prices.studio[studio.plan_tier].monthly)}/mo</p>
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {studio.seats.owners + studio.seats.photographers} / {limit(studio.max_photographers)}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {studio.seats.staff} / {limit(studio.max_staff)}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {formatGigabytes(studio.storage_used_bytes)} / {formatGigabytes(studio.storage_quota_bytes)}
                      <p className={cn("text-xs", pct >= 90 ? "text-destructive" : "text-muted-foreground")}>{pct}% used</p>
                    </td>
                    <td className="px-4 py-3">{studio.sms_addon_enabled ? "Add-on" : "Off"}</td>
                    <td className="px-4 py-3">{studio.reports_addon_enabled ? "Add-on" : "Off"}</td>
                    <td className="px-4 py-3">{studio.billing_addon_enabled ? "Add-on" : "Off"}</td>
                    <td className="px-4 py-3">
                      <StudioStatusBadge studio={studio} now={now} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

function limit(max: number): string {
  return max >= 999 ? "Unlimited" : String(max);
}

function NotConnected() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">VELTYStudio is not connected yet</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm text-muted-foreground">
        <p>
          Set the same secret, <code>VELTY_PLATFORM_SECRET</code> (32+ random characters), on both Workers:
          <code> veltycare-production</code> and VELTYStudio&apos;s production Worker. Then reload this page.
        </p>
        <p>The control center never holds VELTYStudio&apos;s database keys; VELTYStudio checks every request itself.</p>
      </CardContent>
    </Card>
  );
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <Card className="gap-2 py-4">
      <CardHeader className="px-4">
        <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          {icon}
          {label}
        </CardTitle>
      </CardHeader>
      <CardContent className="px-4 text-2xl font-semibold tabular-nums">{value}</CardContent>
    </Card>
  );
}
