import { Suspense } from "react";
import Link from "next/link";
import { CalendarDays, HardDrive, ListOrdered, Stethoscope, Users } from "lucide-react";

import { SetupChecklist } from "@/components/setup/setup-checklist";
import { NoClinic } from "@/components/staff/no-clinic";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatLimit } from "@/lib/plans";
import { getStaffContext } from "@/lib/staff/context";
import { getDashboardCounts } from "@/lib/staff/data";
import { currentTime } from "@/lib/time";
import { formatGigabytes } from "@/lib/utils";

export default function DashboardPage() {
  return (
    <Suspense fallback={<p className="text-muted-foreground">Loading your clinic…</p>}>
      <Dashboard />
    </Suspense>
  );
}

async function Dashboard() {
  const ctx = await getStaffContext();
  if (!ctx) return <NoClinic />;

  const { clinic, role, plan } = ctx;
  const counts = await getDashboardCounts(ctx, currentTime());

  const storagePercent = Math.min(
    100,
    Math.round((counts.usedBytes / clinic.storage_quota_bytes) * 100),
  );

  return (
    <div className="space-y-8">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge>
            Package {plan.tier} · {plan.name}
          </Badge>
          {role && <Badge variant="outline" className="capitalize">{role}</Badge>}
          {clinic.drive_sync_enabled && <Badge variant="secondary">Google Drive backup on</Badge>}
        </div>
        <h1 className="mt-3 text-3xl font-bold tracking-tight">{clinic.name}</h1>
        <p className="text-muted-foreground">{clinic.slug}</p>
      </div>

      <SetupChecklist ctx={ctx} />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          icon={<Stethoscope className="size-4" aria-hidden />}
          label="Doctors"
          value={`${counts.doctors} / ${formatLimit(clinic.max_doctors)}`}
        />
        <Stat
          icon={<Users className="size-4" aria-hidden />}
          label="Staff"
          value={`${counts.staff} / ${formatLimit(clinic.max_staff)}`}
        />
        <Stat
          icon={<Users className="size-4" aria-hidden />}
          label="Patients"
          value={String(counts.patients)}
        />
        <Stat
          icon={<CalendarDays className="size-4" aria-hidden />}
          label="Appointments today"
          value={String(counts.appointmentsToday)}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <HardDrive className="size-5" aria-hidden /> Record storage
          </CardTitle>
          <CardDescription>
            {formatGigabytes(counts.usedBytes)} of{" "}
            {formatGigabytes(clinic.storage_quota_bytes)} used
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div
            className="h-2 w-full overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuenow={storagePercent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Storage used"
          >
            <div className="h-full bg-primary" style={{ width: `${storagePercent}%` }} />
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap gap-3">
        <Button asChild>
          <Link href="/app/queue">
            <ListOrdered aria-hidden /> Open front desk queue
          </Link>
        </Button>
        <Button variant="outline" asChild>
          <Link href="/app/patients">
            <Users aria-hidden /> Patients &amp; records
          </Link>
        </Button>
      </div>
    </div>
  );
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <Card className="gap-2 py-4">
      <CardHeader className="px-4">
        <CardDescription className="flex items-center gap-2">
          {icon}
          {label}
        </CardDescription>
      </CardHeader>
      <CardContent className="px-4 text-2xl font-semibold">{value}</CardContent>
    </Card>
  );
}
