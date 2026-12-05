import { Suspense } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { CalendarDays, HardDrive, Stethoscope, Users } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PLANS, formatLimit } from "@/lib/plans";
import { createClient } from "@/lib/supabase/server";
import { DEMO_COOKIE } from "@/lib/tenant";
import { getManilaDayRange } from "@/lib/time";
import { formatGigabytes } from "@/lib/utils";

export default function DashboardPage() {
  return (
    <Suspense fallback={<p className="text-muted-foreground">Loading your clinic…</p>}>
      <Dashboard />
    </Suspense>
  );
}

async function Dashboard() {
  const supabase = await createClient();
  if (!supabase) redirect("/login");

  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims?.sub;
  if (!userId) redirect("/login?next=/app");

  const { data: memberships } = await supabase
    .from("clinic_members")
    .select("clinic_id, role")
    .eq("user_id", userId)
    .eq("is_active", true);

  if (!memberships?.length) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>No clinic yet</CardTitle>
          <CardDescription>
            Your account is not linked to a clinic. Ask your clinic owner to add you.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const { data: clinics } = await supabase
    .from("clinics")
    .select("*")
    .in(
      "id",
      memberships.map((membership) => membership.clinic_id),
    );

  // The Sales Demo Bar picks the active clinic; otherwise use the first one.
  const demoSlug = (await cookies()).get(DEMO_COOKIE)?.value;
  const clinic = clinics?.find((item) => item.slug === demoSlug) ?? clinics?.[0];
  if (!clinic) redirect("/login");

  const role = memberships.find((membership) => membership.clinic_id === clinic.id)?.role;
  const plan = PLANS[clinic.plan_tier];

  const today = getManilaDayRange();

  const [doctors, staff, patients, appointmentsToday] = await Promise.all([
    supabase
      .from("clinic_members")
      .select("id", { count: "exact", head: true })
      .eq("clinic_id", clinic.id)
      .eq("role", "doctor")
      .eq("is_active", true),
    supabase
      .from("clinic_members")
      .select("id", { count: "exact", head: true })
      .eq("clinic_id", clinic.id)
      .eq("role", "secretary")
      .eq("is_active", true),
    supabase
      .from("patients")
      .select("id", { count: "exact", head: true })
      .eq("clinic_id", clinic.id),
    supabase
      .from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("clinic_id", clinic.id)
      .gte("scheduled_at", today.start)
      .lt("scheduled_at", today.end),
  ]);

  const storagePercent = Math.min(
    100,
    Math.round((clinic.storage_used_bytes / clinic.storage_quota_bytes) * 100),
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

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          icon={<Stethoscope className="size-4" aria-hidden />}
          label="Doctors"
          value={`${doctors.count ?? 0} / ${formatLimit(clinic.max_doctors)}`}
        />
        <Stat
          icon={<Users className="size-4" aria-hidden />}
          label="Staff"
          value={`${staff.count ?? 0} / ${formatLimit(clinic.max_staff)}`}
        />
        <Stat
          icon={<Users className="size-4" aria-hidden />}
          label="Patients"
          value={String(patients.count ?? 0)}
        />
        <Stat
          icon={<CalendarDays className="size-4" aria-hidden />}
          label="Appointments today"
          value={String(appointmentsToday.count ?? 0)}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <HardDrive className="size-5" aria-hidden /> Record storage
          </CardTitle>
          <CardDescription>
            {formatGigabytes(clinic.storage_used_bytes)} of{" "}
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

      <p className="text-sm text-muted-foreground">
        The live queue, patient charts and record uploads arrive in Sprints 3 and 4.
      </p>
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
