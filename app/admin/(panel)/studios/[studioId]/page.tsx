import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2 } from "lucide-react";

import { StudioStatusBadge } from "@/components/admin/studio-status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { formatManilaDate } from "@/lib/format";
import { STUDIO_PLANS, getControlStudio, studioTrialDaysLeft } from "@/lib/products/studio";
import { currentTime } from "@/lib/time";
import { formatGigabytes, formatPeso } from "@/lib/utils";
import { studioAction } from "../actions";

export const metadata: Metadata = { title: "Studio · VELTY Solutions Control Panel" };

export default function AdminStudioPage({ params, searchParams }: PageProps<"/admin/studios/[studioId]">) {
  return (
    <div className="space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href="/admin/studios">
          <ArrowLeft aria-hidden /> All studios
        </Link>
      </Button>
      <Suspense fallback={<p className="text-muted-foreground">Loading studio…</p>}>
        <StudioDetail params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const ROLE_NAMES = { owner: "Owner", photographer: "Photographer", assistant: "Assistant" } as const;

async function StudioDetail({
  params,
  searchParams,
}: {
  params: Promise<{ studioId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const admin = await requirePlatformAdmin();
  const [{ studioId }, query] = await Promise.all([params, searchParams]);
  const result = await getControlStudio(admin, studioId);
  if (!result) notFound();
  if (!result.ok) {
    return (
      <Card className="border-destructive/40">
        <CardContent className="py-6 text-sm">{result.message}</CardContent>
      </Card>
    );
  }
  const { studio, members } = result.data;
  const now = currentTime();
  const plan = STUDIO_PLANS[studio.plan_tier];
  const daysLeft = studioTrialDaysLeft(studio, now);
  const ok = typeof query.ok === "string" ? query.ok : null;
  const error = typeof query.error === "string" ? query.error : null;
  const act = studioAction.bind(null, studio.id);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{studio.name}</h1>
          <p className="mt-1 text-muted-foreground">
            {studio.custom_domain ?? `${studio.slug}.veltysolutions.com`} · VELTYStudio · since {formatManilaDate(studio.created_at)}
          </p>
        </div>
        <StudioStatusBadge studio={studio} now={now} />
      </div>

      {ok && (
        <p role="status" className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          <CheckCircle2 className="size-4" aria-hidden /> {ok}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Package and usage</CardTitle>
            <CardDescription>Change the package in VELTYStudio&apos;s own /admin for now.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Package</dt>
              <dd>
                {studio.plan_tier} · {plan.name} ({formatPeso(plan.launchPricePhp)}/mo)
              </dd>
              <dt className="text-muted-foreground">Photographers</dt>
              <dd className="tabular-nums">
                {studio.seats.owners + studio.seats.photographers} / {studio.max_photographers >= 999 ? "Unlimited" : studio.max_photographers}
              </dd>
              <dt className="text-muted-foreground">Staff</dt>
              <dd className="tabular-nums">
                {studio.seats.staff} / {studio.max_staff >= 999 ? "Unlimited" : studio.max_staff}
              </dd>
              <dt className="text-muted-foreground">Storage</dt>
              <dd className="tabular-nums">
                {formatGigabytes(studio.storage_used_bytes)} / {formatGigabytes(studio.storage_quota_bytes)}
              </dd>
              <dt className="text-muted-foreground">Add-ons</dt>
              <dd>
                {[studio.sms_addon_enabled && "SMS", studio.reports_addon_enabled && "Reports", studio.billing_addon_enabled && "Billing"]
                  .filter(Boolean)
                  .join(", ") || "None"}
              </dd>
              <dt className="text-muted-foreground">Signed up</dt>
              <dd>{studio.signup_source === "self" ? "Self sign-up" : "Created by VELTY"}</dd>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Free trial</CardTitle>
            <CardDescription>
              {studio.trial_ends_at
                ? `Ends ${formatManilaDate(studio.trial_ends_at)}${daysLeft !== null && daysLeft > 0 ? ` (${daysLeft} day${daysLeft === 1 ? "" : "s"} left)` : " (ended)"}. An unpaid trial is suspended 7 days after it ends.`
                : "Not on a trial: paid, or created by VELTY."}
            </CardDescription>
          </CardHeader>
          {studio.trial_ends_at && (
            <CardContent className="space-y-4">
              <form action={act} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="action" value="extend_trial" />
                <div className="space-y-1">
                  <Label htmlFor="days">Extend by</Label>
                  <NativeSelect id="days" name="days" defaultValue="7">
                    <option value="3">3 days</option>
                    <option value="7">7 days</option>
                    <option value="14">14 days</option>
                  </NativeSelect>
                </div>
                <Button type="submit" variant="outline">
                  Extend trial
                </Button>
              </form>
              <form action={act}>
                <input type="hidden" name="action" value="mark_paid" />
                <Button type="submit">Mark paid (end trial)</Button>
              </form>
            </CardContent>
          )}
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Team</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y text-sm">
              {members.map((member) => (
                <li key={member.email} className="flex items-center justify-between gap-2 py-2">
                  <span className="truncate">{member.email}</span>
                  <span className="flex shrink-0 items-center gap-1">
                    <Badge variant="secondary">{ROLE_NAMES[member.role]}</Badge>
                    {member.invite_pending && <Badge variant="outline">Invite pending</Badge>}
                    {!member.is_active && <Badge variant="destructive">Off</Badge>}
                  </span>
                </li>
              ))}
              {members.length === 0 && <li className="py-2 text-muted-foreground">No members.</li>}
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Status</CardTitle>
            <CardDescription>
              Suspended: the website and online booking are off. Staff can still sign in, deliver galleries and export.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {studio.status === "suspended" ? (
              <form action={act}>
                <input type="hidden" name="action" value="reactivate" />
                <Button type="submit">Reactivate studio</Button>
              </form>
            ) : (
              <form action={act} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="action" value="suspend" />
                <input type="hidden" name="slug" value={studio.slug} />
                <div className="space-y-1">
                  <Label htmlFor="confirm">Type {studio.slug} to confirm</Label>
                  <Input id="confirm" name="confirm" autoComplete="off" required />
                </div>
                <Button type="submit" variant="destructive">
                  Suspend studio
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
