import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Building2, HardDrive, Hourglass, PauseCircle, Plus, Wallet } from "lucide-react";

import { TrialStatusBadge } from "@/components/trial/trial-status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { listClinics } from "@/lib/admin/data";
import { ADDONS, PLANS, formatLimit } from "@/lib/plans";
import { currentTime } from "@/lib/time";
import { cn, formatGigabytes, formatPeso } from "@/lib/utils";

export const metadata: Metadata = { title: "Clinics · VELTY Solutions Control Panel" };

export default function AdminClinicsPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Clinics</h1>
          <p className="mt-1 text-muted-foreground">
            Every clinic on VELTYCare: package, seats, storage and status. Clinics can&apos;t change these themselves.
          </p>
        </div>
        <Button asChild>
          <Link href="/admin/clinics/new">
            <Plus aria-hidden /> New clinic
          </Link>
        </Button>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading clinics…</p>}>
        <ClinicTable />
      </Suspense>
    </div>
  );
}

async function ClinicTable() {
  const admin = await requirePlatformAdmin();
  const now = currentTime();
  const clinics = await listClinics(admin, now);
  const active = clinics.filter((clinic) => clinic.status === "active");
  const suspended = clinics.filter((clinic) => clinic.status === "suspended");
  const trials = clinics.filter((clinic) => clinic.status === "trial");
  const monthly = active.reduce((sum, clinic) => sum + PLANS[clinic.plan_tier].launchPricePhp, 0);
  const storage = clinics.reduce((sum, clinic) => sum + clinic.storage_used_bytes, 0);

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Stat icon={<Building2 className="size-4" aria-hidden />} label="Clinics" value={String(clinics.length)} />
        <Stat
          icon={<PauseCircle className="size-4" aria-hidden />}
          label="Suspended"
          value={String(suspended.length)}
        />
        <Stat icon={<Hourglass className="size-4" aria-hidden />} label="Free trials" value={String(trials.length)} />
        <Stat
          icon={<Wallet className="size-4" aria-hidden />}
          label="Monthly fees (launch prices, active)"
          value={formatPeso(monthly)}
        />
        <Stat icon={<HardDrive className="size-4" aria-hidden />} label="Storage used" value={formatGigabytes(storage)} />
      </div>

      <Card className="gap-0 py-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground uppercase">
              <tr>
                <th className="px-4 py-3 font-medium">Clinic</th>
                <th className="px-4 py-3 font-medium">Package</th>
                <th className="px-4 py-3 font-medium">Doctors</th>
                <th className="px-4 py-3 font-medium">Staff</th>
                <th className="px-4 py-3 font-medium">Storage</th>
                <th className="px-4 py-3 font-medium">Drive</th>
                <th className="px-4 py-3 font-medium">SMS credits</th>
                <th className="px-4 py-3 font-medium">Reports</th>
                <th className="px-4 py-3 font-medium">Billing</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {clinics.map((clinic) => {
                const plan = PLANS[clinic.plan_tier];
                const storagePct = Math.round((clinic.storage_used_bytes / clinic.storage_quota_bytes) * 100);
                return (
                  <tr key={clinic.id} className="border-b last:border-0 hover:bg-muted/30">
                    <td className="px-4 py-3">
                      <Link href={`/admin/clinics/${clinic.id}`} className="font-medium hover:underline">
                        {clinic.name}
                      </Link>
                      <p className="text-xs text-muted-foreground">{clinic.custom_domain ?? clinic.slug}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-medium">{plan.tier}</span>{" "}
                      <span className="text-muted-foreground">· {plan.name}</span>
                      <p className="text-xs text-muted-foreground">{formatPeso(plan.launchPricePhp)}/mo</p>
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      <Seats used={clinic.seats.doctors} max={clinic.max_doctors} />
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      <Seats used={clinic.seats.staff} max={clinic.max_staff} />
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {formatGigabytes(clinic.storage_used_bytes)} / {formatGigabytes(clinic.storage_quota_bytes)}
                      <p className={cn("text-xs", storagePct >= 90 ? "text-destructive" : "text-muted-foreground")}>
                        {storagePct}% used
                      </p>
                    </td>
                    <td className="px-4 py-3">{clinic.drive_sync_enabled ? "On" : "Off"}</td>
                    <td className="px-4 py-3 tabular-nums">{clinic.sms_credits_balance.toLocaleString("en-PH")}</td>
                    <td className="px-4 py-3">
                      {ADDONS.reports.includedIn.includes(clinic.plan_tier) ? "Included" : clinic.reports_addon_enabled ? "Add-on" : "Off"}
                    </td>
                    <td className="px-4 py-3">
                      {ADDONS.billing.includedIn.includes(clinic.plan_tier) ? "Included" : clinic.billing_addon_enabled ? "Add-on" : "Off"}
                    </td>
                    <td className="px-4 py-3">
                      <TrialStatusBadge status={clinic.status} trialEndsAt={clinic.trial_ends_at} now={now} />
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

function Seats({ used, max }: { used: number; max: number }) {
  const full = max < 999 && used >= max;
  return (
    <span className={cn(full && "font-medium text-amber-700")}>
      {used} / {formatLimit(max)}
    </span>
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
