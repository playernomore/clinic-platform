import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, ExternalLink, PencilLine } from "lucide-react";

import {
  AdminInviteForm,
  DetailsForm,
  MemberToggle,
  MessagingControl,
  PackageForm,
  ReportsAddonControl,
  BillingAddonControl,
  StatusControl,
  TrialControl,
  WebAddressControl,
} from "@/components/admin/clinic-controls";
import { TrialStatusBadge } from "@/components/trial/trial-status-badge";
import { RecordPaymentForm, ResendReceiptButton } from "@/components/admin/subscription-controls";
import { listPayments, onlinePaymentsReady, quoteFor } from "@/lib/subscription/data";
import { formatManilaDay, formatPhp, manilaDateKey, methodLabel, subscriptionState } from "@/lib/subscription/rules";
import { BookingLinks, type BookingLink } from "@/components/admin/booking-links";
import { ImportControl } from "@/components/admin/import-controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { getClinic } from "@/lib/admin/data";
import { getClinicUpgrades } from "@/lib/admin/upgrades";
import {
  ApplyUpgradeForm,
  BillingTypeBadge,
  DeclineRequestButton,
  RemoveAddonButton,
} from "@/components/admin/upgrade-controls";
import { roleName } from "@/lib/admin/validate";
import { formatManilaDate } from "@/lib/format";
import { PLANS, formatLimit, upgradeName } from "@/lib/plans";
import { isDemoModeEnabled } from "@/lib/tenant";
import { clinicPublicUrl } from "@/lib/booking/manage-rules";
import { parseThemeConfig } from "@/lib/theme";
import { currentTime } from "@/lib/time";
import { formatTrialDate, trialInfo } from "@/lib/trial";
import { formatGigabytes, formatPeso } from "@/lib/utils";
import { getPriceList } from "@/lib/prices";

export const metadata: Metadata = { title: "Clinic · VELTY Solutions Control Panel" };

export default function AdminClinicPage({ params, searchParams }: PageProps<"/admin/clinics/[clinicId]">) {
  return (
    <div className="space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href="/admin/clinics">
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
  const [{ clinicId }, query, admin, prices] = await Promise.all([params, searchParams, requirePlatformAdmin(), getPriceList()]);
  const data = await getClinic(admin, clinicId, currentTime());
  if (!data) notFound();
  const upgrades = await getClinicUpgrades(admin, clinicId);
  const { clinic, members } = data;
  const plan = PLANS[clinic.plan_tier];
  const demo = admin.mode === "demo";
  const now = currentTime();
  const trial = trialInfo(clinic, now);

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
            <TrialStatusBadge status={clinic.status} trialEndsAt={clinic.trial_ends_at} now={now} />
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">{clinic.name}</h1>
          <p className="text-sm text-muted-foreground">
            {clinic.custom_domain ?? clinic.slug} · since {formatManilaDate(clinic.created_at)} · {formatPeso(prices.care[clinic.plan_tier].monthly)}/mo
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href={demo ? `/sites/${clinic.slug}` : clinicPublicUrl(clinic, "")} target="_blank">
              <ExternalLink aria-hidden /> View website
            </Link>
          </Button>
          <Button asChild size="sm">
            <Link href={`/admin/clinics/${clinic.id}/site`}>
              <PencilLine aria-hidden /> Edit website
            </Link>
          </Button>
          {demo && isDemoModeEnabled() && (
            <Button asChild variant="outline" size="sm">
              <Link href={`/app/settings/site?demo=${clinic.slug}`}>Open as clinic owner</Link>
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
        <Usage label="Branches allowed" value={formatLimit(clinic.max_branches)} />
        <Usage label="SMS credits" value={clinic.sms_credits_balance.toLocaleString("en-PH")} />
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
              Only VELTY Care can change these. Downgrades are blocked while seats or storage are over the new limits.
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
              {!clinic.custom_domain && !demo ? (
                <div className="mt-4 border-t pt-4">
                  <WebAddressControl clinicId={clinic.id} />
                </div>
              ) : null}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Confirmations & reminders</CardTitle>
              <CardDescription>
                Email is free for every clinic. SMS uses prepaid credits: one per 160-character text, never expire.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <MessagingControl clinicId={clinic.id} credits={clinic.sms_credits_balance} />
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
          {trial.state !== "none" ? (
          <Card>
            <CardHeader>
              <CardTitle>Free trial</CardTitle>
              <CardDescription>
                {trial.state === "running"
                  ? `${trial.daysLeft} day${trial.daysLeft === 1 ? "" : "s"} left, ends ${formatTrialDate(trial.endsAt)}.`
                  : trial.state === "grace"
                    ? `Ended ${formatTrialDate(trial.endsAt)}; grace until ${formatTrialDate(trial.locksAt)} (${trial.daysLeft} day${trial.daysLeft === 1 ? "" : "s"}), then website, booking and new records turn off.`
                    : `Ended ${formatTrialDate(trial.endsAt)}, locked since ${formatTrialDate(trial.locksAt)}: website, booking and new records are off; staff can still read and export.`}{" "}
                Trial storage is capped at 1 GB. Converting sets the full package limits; a payment (online or Mark paid below) converts it too.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <TrialControl clinicId={clinic.id} tier={clinic.plan_tier} />
            </CardContent>
          </Card>
          ) : (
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
          )}
        </div>
      </div>

      {!demo && <SubscriptionCard clinic={clinic} now={now} />}

      <Card>
        <CardHeader>
          <CardTitle>Add-ons & Done-For-You services</CardTitle>
          <CardDescription>
            Add-ons on top of the package: {formatPeso(upgrades.monthlyAddonsPhp)}/mo. One-time services and SMS
            credits are invoiced once and never count toward monthly revenue.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-5">
            {upgrades.requests.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-sm font-semibold">Requested by the clinic</h3>
                <ul className="divide-y rounded-lg border border-amber-200 bg-amber-50/50">
                  {upgrades.requests.map((request) => (
                    <li key={request.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">
                          {upgradeName(request.code)}
                          {request.quantity > 1 && ` × ${request.quantity}`}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {formatManilaDate(request.created_at)}
                          {request.note && ` · “${request.note}”`}
                        </p>
                      </div>
                      <DeclineRequestButton clinicId={clinic.id} requestId={request.id} />
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-muted-foreground">
                  Once the clinic pays, apply it below. Applying closes the request.
                </p>
              </section>
            )}
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">Active monthly add-ons</h3>
              {upgrades.addons.length === 0 ? (
                <p className="text-sm text-muted-foreground">None yet.</p>
              ) : (
                <ul className="divide-y rounded-lg border">
                  {upgrades.addons.map((addon) => (
                    <li key={addon.code} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">
                          {upgradeName(addon.code)}
                          {addon.quantity > 1 && ` × ${addon.quantity}`}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {formatPeso(Number(addon.monthly_price_php) * addon.quantity)}/mo · since {formatManilaDate(addon.started_at)}
                        </p>
                      </div>
                      <RemoveAddonButton clinicId={clinic.id} code={addon.code} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">History</h3>
              {upgrades.history.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing applied yet.</p>
              ) : (
                <ul className="space-y-1.5 text-sm">
                  {upgrades.history.map((row) => (
                    <li key={row.id} className="flex flex-wrap items-center gap-2">
                      <span className="text-muted-foreground tabular-nums">{formatManilaDate(row.applied_at)}</span>
                      <span>
                        {row.action === "removed" ? "Stopped" : "Applied"} {upgradeName(row.code)}
                        {row.quantity > 1 && ` × ${row.quantity}`}
                      </span>
                      {row.action === "applied" && <BillingTypeBadge code={row.code} />}
                      {row.action === "applied" && Number(row.amount_php) > 0 && (
                        <span className="text-muted-foreground">{formatPeso(Number(row.amount_php))}</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {upgrades.invoices.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  Invoices: {upgrades.invoices.map((invoice) => `${invoice.invoice_no} (${invoice.status})`).join(", ")}
                </p>
              )}
            </section>
          </div>
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Apply after payment</h3>
            <ApplyUpgradeForm clinicId={clinic.id} />
            <p className="text-xs text-muted-foreground">
              Several items, or a quote first?{" "}
              <Link href={`/admin/quotes/new?clinic=${clinic.id}`} className="underline underline-offset-4">
                Build a quote
              </Link>
              .
            </p>
          </section>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Import from CSV</CardTitle>
            <CardDescription>
              Paper-to-Cloud encoding: patients from paper records, or the dispensary&apos;s opening stock and prices.
              Check the file first, then import. Logged in the clinic&apos;s audit log.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ImportControl clinicId={clinic.id} hasDispensary={clinic.has_dispensary} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Facebook & Google booking links</CardTitle>
            <CardDescription>For the &quot;Book Now&quot; &amp; Google Maps setup service. Copy a link, then follow the steps.</CardDescription>
          </CardHeader>
          <CardContent>
            <BookingLinks links={bookingLinks(clinic)} />
          </CardContent>
        </Card>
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

/** Main booking link, then one per branch and per doctor (preselected on /book). */
function bookingLinks(clinic: { slug: string; custom_domain: string | null; theme_config: Parameters<typeof parseThemeConfig>[0] }): BookingLink[] {
  const theme = parseThemeConfig(clinic.theme_config);
  const url = (query: string) => clinicPublicUrl(clinic, `/book${query}`);
  return [
    { label: "Main booking link", url: url("") },
    ...(theme.branches.length > 1
      ? theme.branches.map((branch) => ({ label: `Branch: ${branch.name}`, url: url(`?branch=${encodeURIComponent(branch.id)}`) }))
      : []),
    ...theme.doctors.map((doctor) => ({ label: `Doctor: ${doctor.name}`, url: url(`?doctor=${encodeURIComponent(doctor.id)}`) })),
  ];
}

/** 024: what the clinic has paid, and "Mark paid" for GCash / bank / cash payments. */
async function SubscriptionCard({
  clinic,
  now,
}: {
  clinic: Parameters<typeof quoteFor>[0] & { paid_until: string | null };
  now: Date;
}) {
  const [monthly, annual, payments] = await Promise.all([quoteFor(clinic, "monthly"), quoteFor(clinic, "annual"), listPayments(clinic.id, 20)]);
  const s = subscriptionState(clinic, now);
  const summary =
    s.state === "active"
      ? `Paid until ${formatManilaDay(s.paidUntil)} (${s.daysLeft} day${s.daysLeft === 1 ? "" : "s"} left).`
      : s.state === "overdue"
        ? `Overdue since ${formatManilaDay(s.paidUntil)}; suspends automatically on ${formatManilaDay(s.suspendsAt)}.`
        : s.state === "active_manual"
          ? "Active, no paid-until date (billed outside the app). Recording a payment starts tracking it."
          : s.state === "suspended"
            ? "Suspended. Recording a payment reactivates the clinic."
            : "On free trial. A payment converts it: the paid period starts when the trial ends.";
  const statusLabel: Record<string, string> = { pending: "Not completed", failed: "Failed", cancelled: "Cancelled" };
  return (
    <Card>
      <CardHeader>
        <CardTitle>Subscription & payments</CardTitle>
        <CardDescription>
          {summary} Price now: {formatPhp(monthly.total)}/month or {formatPhp(annual.total)}/year.{" "}
          {onlinePaymentsReady() ? "Online payment (PayMongo) is on." : "Online payment is off until the PayMongo secrets are set."}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6 lg:grid-cols-2">
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Mark paid (GCash, bank transfer, cash)</h3>
          <RecordPaymentForm clinicId={clinic.id} monthlyPhp={monthly.total} annualPhp={annual.total} today={manilaDateKey(now)} />
        </section>
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Payments</h3>
          {payments.length === 0 ? (
            <p className="text-sm text-muted-foreground">No payments yet.</p>
          ) : (
            <ul className="divide-y rounded-lg border text-sm">
              {payments.map((p) => (
                <li key={p.id} className="space-y-1 px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{formatPhp(Number(p.amount_php))}</span>
                    <span className="text-muted-foreground">{p.cycle === "annual" ? "12 months" : "1 month"}</span>
                    <Badge variant={p.status === "paid" ? "default" : "secondary"}>
                      {p.status === "paid" ? p.receipt_number : (statusLabel[p.status] ?? p.status)}
                    </Badge>
                    <span className="text-muted-foreground">
                      {p.provider === "manual" ? `${methodLabel(p.method)} (recorded)` : `PayMongo${p.method ? ` · ${methodLabel(p.method)}` : ""}`}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {p.status === "paid"
                      ? `Paid ${formatManilaDay(p.paid_at ?? p.created_at)} · covers to ${formatManilaDay(p.period_end ?? p.created_at)}${p.recorded_by ? ` · by ${p.recorded_by}` : ""}${p.receipt_emailed_at ? " · receipt emailed" : ""}`
                      : `Started ${formatManilaDay(p.created_at)}${p.failure_reason ? ` · ${p.failure_reason}` : ""}`}
                    {p.reference ? ` · Ref ${p.reference}` : ""}
                  </p>
                  {p.status === "paid" && <ResendReceiptButton clinicId={clinic.id} paymentId={p.id} />}
                </li>
              ))}
            </ul>
          )}
        </section>
      </CardContent>
    </Card>
  );
}
