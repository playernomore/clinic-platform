import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, ExternalLink } from "lucide-react";

import {
  AdminInviteForm,
  DetailsForm,
  MemberToggle,
  MessagingControl,
  PackageForm,
  ReportsAddonControl,
  BillingAddonControl,
  StatusControl,
} from "@/components/admin/clinic-controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { getClinic } from "@/lib/admin/data";
import { roleName } from "@/lib/admin/validate";
import { formatManilaDate } from "@/lib/format";
import { PLANS, formatLimit } from "@/lib/plans";
import { isDemoModeEnabled } from "@/lib/tenant";
import { currentTime } from "@/lib/time";
import { formatGigabytes, formatPeso } from "@/lib/utils";

export const metadata: Metadata = { title: "Clinic · Platform admin" };

export default function AdminClinicPage({ params, searchParams }: PageProps<"/admin/clinics/[clinicId]">) {
  return (
    <div className="space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href="/admin">
          <ArrowLeft aria-hidden /> All clinics
        </Link>
      </Button>
      <Suspense fallback={<p className="text-muted-foreground">Loading clinic…</p>}>
        <ClinicDetail params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function ClinicDetail({
  params,
  searchParams,
}: {
  params: Promise<{ clinicId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ clinicId }, query, admin] = await Promise.all([params, searchParams, requirePlatformAdmin()]);
  const data = await getClinic(admin, clinicId, currentTime());
  if (!data) notFound();
  const { clinic, members } = data;
  const plan = PLANS[clinic.plan_tier];
  const demo = admin.mode === "demo";

  return (
    <>
      {query.created && (
        <p role="status" className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          <CheckCircle2 className="size-4" aria-hidden /> Clinic created with a starter website.
          {demo ? " In the demo no invite email is sent." : " The owner has an email invite."}
        </p>
      )}

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge>
              Package {plan.tier} · {plan.name}
            </Badge>
            {clinic.status === "active" ? <Badge variant="secondary">Active</Badge> : <Badge variant="destructive">Suspended</Badge>}
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">{clinic.name}</h1>
          <p className="text-sm text-muted-foreground">
            {clinic.custom_domain ?? clinic.slug} · since {formatManilaDate(clinic.created_at)} · {formatPeso(plan.launchPricePhp)}/mo
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href={`/sites/${clinic.slug}`} target="_blank">
              <ExternalLink aria-hidden /> View website
            </Link>
          </Button>
          {demo && isDemoModeEnabled() && (
            <Button asChild size="sm">
              <Link href={`/app/settings/site?demo=${clinic.slug}`}>Open as clinic owner</Link>
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Usage label="Doctors" value={`${clinic.seats.doctors} / ${formatLimit(clinic.max_doctors)}`} />
        <Usage label="Staff (front desk)" value={`${clinic.seats.staff} / ${formatLimit(clinic.max_staff)}`} />
        <Usage
          label="Storage"
          value={`${formatGigabytes(clinic.storage_used_bytes)} / ${formatGigabytes(clinic.storage_quota_bytes)}`}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Package & limits</CardTitle>
            <CardDescription>
              Only ClinicSuite can change these. Downgrades are blocked while seats or storage are over the new limits.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PackageForm
              clinicId={clinic.id}
              tier={clinic.plan_tier}
              maxDoctors={clinic.max_doctors}
              maxStaff={clinic.max_staff}
              quotaBytes={clinic.storage_quota_bytes}
              driveSync={clinic.drive_sync_enabled}
            />
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Details</CardTitle>
              <CardDescription>Web address: {clinic.slug} (fixed after creation)</CardDescription>
            </CardHeader>
            <CardContent>
              <DetailsForm clinicId={clinic.id} name={clinic.name} customDomain={clinic.custom_domain} tier={clinic.plan_tier} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Confirmations & reminders</CardTitle>
              <CardDescription>
                Email is free for every clinic. SMS is a paid add-on billed separately (about PHP 0.56 per text).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <MessagingControl clinicId={clinic.id} smsAddon={clinic.sms_addon_enabled} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Reports</CardTitle>
              <CardDescription>Paid add-on on top of any package: visits, no-shows, waits, doctors, branches.</CardDescription>
            </CardHeader>
            <CardContent>
              <ReportsAddonControl clinicId={clinic.id} tier={clinic.plan_tier} enabled={clinic.reports_addon_enabled} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Billing</CardTitle>
              <CardDescription>Paid add-on on top of any package: visit bills, Senior/PWD discount, HMO claims.</CardDescription>
            </CardHeader>
            <CardContent>
              <BillingAddonControl clinicId={clinic.id} tier={clinic.plan_tier} enabled={clinic.billing_addon_enabled} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Status</CardTitle>
              <CardDescription>
                Suspending turns off the public website and online booking. Staff keep access to the queue, charts and
                patient exports, so care and RA 10173 requests are never blocked.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <StatusControl clinicId={clinic.id} status={clinic.status} />
            </CardContent>
          </Card>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Staff accounts</CardTitle>
          <CardDescription>
            Owners manage their own staff in Settings. Use this to add a replacement owner or switch off an account.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <ul className="divide-y rounded-lg border">
            {members.map((member) => (
              <li key={member.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{member.email}</p>
                  <p className="text-xs text-muted-foreground">
                    {roleName(member.role)}
                    {member.invite_pending && " · invite pending"}
                    {!member.is_active && " · deactivated"}
                  </p>
                </div>
                <MemberToggle clinicId={clinic.id} memberId={member.id} active={member.is_active} />
              </li>
            ))}
          </ul>
          <AdminInviteForm clinicId={clinic.id} />
        </CardContent>
      </Card>
    </>
  );
}

function Usage({ label, value }: { label: string; value: string }) {
  return (
    <Card className="gap-1 py-4">
      <CardContent className="px-4">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="text-xl font-semibold tabular-nums">{value}</p>
      </CardContent>
    </Card>
  );
}
