import { Suspense } from "react";
import type { Metadata } from "next";

import { InviteStaffForm, StaffTable } from "@/components/settings/staff-table";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DEMO_SALES_EMAIL } from "@/lib/demo/clinic-registry";
import { formatLimit } from "@/lib/plans";
import { listStaff } from "@/lib/settings/data";
import { listMemberBasics } from "@/lib/settings/profiles";
import { seatCounts } from "@/lib/settings/limits";
import { requireStaffContext } from "@/lib/staff/context";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Staff" };

export default function StaffSettingsPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Staff</h1>
        <p className="mt-1 text-muted-foreground">
          Invite doctors and front desk staff, change roles, keep each person&apos;s profile, or switch off an account when
          someone leaves.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading staff…</p>}>
        <Staff />
      </Suspense>
    </div>
  );
}

async function Staff() {
  const ctx = await requireStaffContext();
  if (ctx.role !== "owner") {
    return (
      <Card>
        <CardContent className="pt-6 text-sm text-muted-foreground">Only the clinic owner can manage staff.</CardContent>
      </Card>
    );
  }
  const [members, basics] = await Promise.all([listStaff(ctx), listMemberBasics(ctx)]);
  const byId = new Map(basics.map((member) => [member.id, member]));
  const seats = seatCounts(members);
  const doctorsFull = seats.doctors >= ctx.clinic.max_doctors;
  const staffFull = seats.staff >= ctx.clinic.max_staff;

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        <Meter label="Doctors" used={seats.doctors} max={ctx.clinic.max_doctors} />
        <Meter label="Front desk" used={seats.staff} max={ctx.clinic.max_staff} />
        <Card className="gap-1 py-4">
          <CardContent className="px-4">
            <p className="text-sm text-muted-foreground">Owners</p>
            <p className="text-xl font-semibold tabular-nums">{seats.owners}</p>
            <p className="text-xs text-muted-foreground">Not counted against your plan</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Invite someone</CardTitle>
          <CardDescription>
            Your {ctx.plan.name} plan includes {formatLimit(ctx.clinic.max_doctors)} doctor
            {ctx.clinic.max_doctors === 1 ? "" : "s"} and {formatLimit(ctx.clinic.max_staff)} front desk staff. They get an
            email to set a password.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <InviteStaffForm doctorsFull={doctorsFull} staffFull={staffFull} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Team</CardTitle>
          <CardDescription>Deactivated accounts can&apos;t sign in. Their past notes and audit entries stay on file.</CardDescription>
        </CardHeader>
        <CardContent>
          <StaffTable
            rows={members.map((member) => ({
              ...member,
              isYou: ctx.mode === "demo" ? member.email === DEMO_SALES_EMAIL : byId.get(member.id)?.user_id === ctx.userId,
              name: byId.get(member.id)?.display_name ?? null,
              hasPhoto: !!byId.get(member.id)?.photo_path,
              profileLink: ctx.mode !== "demo",
            }))}
          />
        </CardContent>
      </Card>
    </>
  );
}

function Meter({ label, used, max }: { label: string; used: number; max: number }) {
  const unlimited = max >= 999;
  const pct = unlimited ? 0 : Math.min(100, Math.round((used / Math.max(max, 1)) * 100));
  return (
    <Card className="gap-1 py-4">
      <CardContent className="space-y-2 px-4">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="text-xl font-semibold tabular-nums">
          {used} / {formatLimit(max)}
        </p>
        {!unlimited && (
          <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className={cn("h-full rounded-full", pct >= 100 ? "bg-amber-500" : "bg-primary")} style={{ width: `${pct}%` }} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
