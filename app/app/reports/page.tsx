import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { BarChart3, CalendarCheck2, Clock, Download, Lock, UserPlus, Users, Wallet } from "lucide-react";

import { BarList, ColumnChart, StatTile } from "@/components/reports/charts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { ADDONS } from "@/lib/plans";
import { demoReport } from "@/lib/reports/demo";
import { canViewReports, getClinicReport, hasReportsAddon } from "@/lib/reports/query";
import { RANGE_PRESETS, daysBetween, parseRange, presetRange, type ReportRange } from "@/lib/reports/range";
import type { ClinicReport } from "@/lib/reports/types";
import { logAudit } from "@/lib/staff/audit";
import { requireStaffContext, type StaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";
import { formatPeso } from "@/lib/utils";

export const metadata: Metadata = { title: "Reports" };

export default function ReportsPage({ searchParams }: PageProps<"/app/reports">) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight sm:text-3xl">
          <BarChart3 className="size-7" aria-hidden /> Reports
        </h1>
        <p className="mt-1 text-muted-foreground">
          How the clinic is doing: visits, no-shows, waiting times, doctors, branches and payments. Counts only, no
          patient names.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading reports…</p>}>
        <Reports searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : "–");
const mins = (value: number | null) => (value === null ? "–" : `${Math.round(value)} min`);

function dayLabel(date: string, long = false): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    ...(long ? { weekday: "short" } : {}),
    timeZone: "UTC",
  });
}

function hourLabel(hour: number): string {
  return `${hour % 12 === 0 ? 12 : hour % 12}${hour < 12 ? "a" : "p"}`;
}

async function Reports({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [params, ctx] = await Promise.all([searchParams, requireStaffContext()]);
  const now = currentTime();

  if (!canViewReports(ctx)) {
    return (
      <Card>
        <CardContent className="pt-6 text-sm text-muted-foreground">
          Reports are for the clinic owner and doctors, because they include fee totals.
        </CardContent>
      </Card>
    );
  }
  if (!hasReportsAddon(ctx)) return <LockedPreview ctx={ctx} now={now} />;

  const branches = ctx.theme.branches.map((b) => b.name);
  const range = parseRange(params, now, branches);
  const result = await getClinicReport(ctx, range, now);
  if (!result.ok) {
    return (
      <Card>
        <CardContent className="pt-6 text-sm text-destructive">
          {result.reason === "addon_required"
            ? "Reports aren't turned on for this clinic."
            : "Reports couldn't be loaded. Please try again."}
        </CardContent>
      </Card>
    );
  }
  await logAudit(ctx, "reports.viewed", "clinics", ctx.clinic.id, { from: range.from, to: range.to, branch: range.branch }, now);

  const query = new URLSearchParams({ from: range.from, to: range.to, ...(range.branch ? { branch: range.branch } : {}) });
  return (
    <div className="space-y-6">
      <Filters range={range} branches={branches} csvHref={`/api/reports/export?${query}`} />
      <ReportBody report={result.report} range={range} multiBranch={branches.length > 1} />
    </div>
  );
}

function Filters({ range, branches, csvHref }: { range: ReportRange; branches: string[]; csvHref: string }) {
  return (
    <form method="get" className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
      <div className="space-y-1.5">
        <Label htmlFor="range">Period</Label>
        <NativeSelect id="range" name="range" defaultValue={range.preset}>
          {RANGE_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
          <option value="custom">Custom dates</option>
        </NativeSelect>
      </div>
      {branches.length > 1 && (
        <div className="space-y-1.5">
          <Label htmlFor="branch">Branch</Label>
          <NativeSelect id="branch" name="branch" defaultValue={range.branch ?? ""}>
            <option value="">All branches</option>
            {branches.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      <Button type="submit" variant="outline">
        Show
      </Button>
      <div className="space-y-1.5">
        <Label htmlFor="from">From (custom)</Label>
        <Input id="from" type="date" name="from" defaultValue={range.from} className="w-40" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="to">To (custom)</Label>
        <Input id="to" type="date" name="to" defaultValue={range.to} className="w-40" />
      </div>
      <div className="ml-auto flex items-center gap-3">
        <span className="text-sm text-muted-foreground">
          {dayLabel(range.from)} – {dayLabel(range.to)}
          {range.branch ? ` · ${range.branch}` : ""}
        </span>
        <Button asChild variant="outline" size="sm">
          <a href={csvHref}>
            <Download aria-hidden /> CSV
          </a>
        </Button>
      </div>
    </form>
  );
}

function ReportBody({ report, range, multiBranch }: { report: ClinicReport; range: ReportRange; multiBranch: boolean }) {
  const t = report.totals;
  const days = daysBetween(range.from, range.to) + 1;
  const byDate = new Map(report.by_day.map((d) => [d.date, d]));
  const dayData = [];
  for (let i = 0; i < days && i < 92; i++) {
    const date = new Date(Date.parse(`${range.from}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10);
    const row = byDate.get(date);
    dayData.push({
      key: date,
      label: dayLabel(date),
      value: row?.visits ?? 0,
      tooltip: `${dayLabel(date, true)}: ${row?.visits ?? 0} visits, ${row?.completed ?? 0} seen, ${row?.no_show ?? 0} no-show`,
    });
  }
  const hours = report.by_hour.length
    ? Array.from(
        { length: Math.max(...report.by_hour.map((h) => h.hour)) - Math.min(...report.by_hour.map((h) => h.hour)) + 1 },
        (_, i) => Math.min(...report.by_hour.map((h) => h.hour)) + i,
      )
    : [];
  const hourData = hours.map((hour) => {
    const visits = report.by_hour.find((h) => h.hour === hour)?.visits ?? 0;
    return { key: String(hour), label: hourLabel(hour), value: visits, tooltip: `${hourLabel(hour)}: ${visits} patients seen` };
  });
  const busiest = [...report.by_hour].sort((a, b) => b.visits - a.visits)[0];
  const sent = (kind: string, status: string) =>
    report.messages.filter((m) => m.kind === kind && m.status === status).reduce((s, m) => s + m.count, 0);

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          icon={<CalendarCheck2 className="size-4" aria-hidden />}
          label="Visits"
          value={String(t.visits)}
          hint={`${t.completed} seen · ${t.open} still open`}
        />
        <StatTile
          icon={<Users className="size-4" aria-hidden />}
          label="No-show rate"
          value={pct(t.no_show, t.visits)}
          hint={`${t.no_show} no-shows · ${t.cancelled} cancelled`}
        />
        <StatTile
          icon={<Clock className="size-4" aria-hidden />}
          label="Average wait"
          value={mins(report.wait.avg_wait_min)}
          hint={`Longest ${mins(report.wait.max_wait_min)} · consult ${mins(report.wait.avg_consult_min)}`}
        />
        <StatTile
          icon={<Wallet className="size-4" aria-hidden />}
          label="Fees recorded"
          value={formatPeso(t.fee_total)}
          hint={`${t.fee_visits} of ${t.completed} seen visits had a fee`}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Visits per day</CardTitle>
          <CardDescription>All booked and walk-in visits, by appointment date. Hover a bar for details.</CardDescription>
        </CardHeader>
        <CardContent>
          <ColumnChart
            data={dayData}
            ariaLabel="Visits per day"
            everyNthLabel={dayData.length > 31 ? 7 : dayData.length > 14 ? 3 : 1}
          />
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-muted-foreground">Show as table</summary>
            <table className="mt-2 w-full text-left tabular-nums">
              <thead className="text-muted-foreground">
                <tr>
                  <th className="py-1 font-medium">Date</th>
                  <th className="py-1 font-medium">Visits</th>
                  <th className="py-1 font-medium">Seen</th>
                  <th className="py-1 font-medium">No-show</th>
                </tr>
              </thead>
              <tbody>
                {report.by_day.map((d) => (
                  <tr key={d.date} className="border-t">
                    <td className="py-1">{dayLabel(d.date, true)}</td>
                    <td className="py-1">{d.visits}</td>
                    <td className="py-1">{d.completed}</td>
                    <td className="py-1">{d.no_show}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Busiest hours</CardTitle>
            <CardDescription>
              Patients seen by hour of their appointment.
              {busiest ? ` Peak: ${hourLabel(busiest.hour)} (${busiest.visits}).` : ""}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ColumnChart data={hourData} ariaLabel="Patients seen by hour" height={120} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Patients</CardTitle>
            <CardDescription>Where visits come from and who is new.</CardDescription>
          </CardHeader>
          <CardContent>
            <BarList
              ariaLabel="Patient sources"
              rows={[
                { name: "Online booking", value: t.online, note: pct(t.online, t.visits) },
                { name: "Walk-in", value: t.walk_in, note: pct(t.walk_in, t.visits) },
                { name: "New patients", value: t.new_patients, note: `of ${t.unique_patients} patients` },
                { name: "Senior / PWD visits", value: t.senior_pwd, note: "20% discount" },
              ]}
            />
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Doctors</CardTitle>
            <CardDescription>Visits per doctor, with no-shows.</CardDescription>
          </CardHeader>
          <CardContent>
            <BarList
              ariaLabel="Visits per doctor"
              rows={report.by_doctor.map((d) => ({
                name: d.name,
                value: d.visits,
                note: `${d.no_show ?? 0} no-show`,
              }))}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Payment</CardTitle>
            <CardDescription>Patients seen, by HMO or self-pay.</CardDescription>
          </CardHeader>
          <CardContent>
            <BarList ariaLabel="Visits by payment" rows={report.by_payment.map((d) => ({ name: d.name, value: d.visits }))} />
          </CardContent>
        </Card>
      </div>

      {multiBranch && !range.branch && (
        <Card>
          <CardHeader>
            <CardTitle>Branches</CardTitle>
            <CardDescription>Side by side for the same period.</CardDescription>
          </CardHeader>
          <CardContent>
            <BarList
              ariaLabel="Visits per branch"
              rows={report.by_branch.map((d) => ({
                name: d.name,
                value: d.visits,
                note: `${pct(d.no_show ?? 0, d.visits)} no-show · ${formatPeso(d.fee_total ?? 0)}`,
              }))}
            />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Confirmations & reminders</CardTitle>
          <CardDescription>Messages sent to patients who booked online (email, and SMS with the add-on).</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2 text-sm">
          <Badge variant="secondary">{sent("confirmation", "sent")} confirmations sent</Badge>
          <Badge variant="secondary">{sent("reminder", "sent")} reminders sent</Badge>
          {sent("confirmation", "failed") + sent("reminder", "failed") > 0 && (
            <Badge variant="destructive">{sent("confirmation", "failed") + sent("reminder", "failed")} failed</Badge>
          )}
        </CardContent>
      </Card>
    </>
  );
}

/** Clinics without the add-on: a dimmed sample report and how to get it. */
function LockedPreview({ ctx, now }: { ctx: StaffContext; now: Date }) {
  const sample = demoReport("sample", ctx.theme, { ...presetRange("30d", now), branch: null }, now, false);
  const range: ReportRange = { preset: "30d", ...presetRange("30d", now), branch: null };
  return (
    <div className="relative">
      <div aria-hidden className="pointer-events-none space-y-6 opacity-40 blur-[2px] select-none">
        <ReportBody report={sample} range={range} multiBranch={false} />
      </div>
      <div className="absolute inset-x-0 top-8 flex justify-center px-4">
        <Card className="max-w-md shadow-lg">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Lock className="size-5" aria-hidden /> Reports is an add-on
            </CardTitle>
            <CardDescription>
              See visits, no-show rates, waiting times, busiest hours, per-doctor numbers and HMO mix for any date range,
              with CSV download. Add-on for {ADDONS.reports.priceLabel} on top of your package.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            {ctx.role === "owner" ? (
              <Button asChild>
                <Link href="/app/settings/addons#addon_reports">Add Reports from Add-ons</Link>
              </Button>
            ) : (
              <p className="flex items-center gap-2">
                <UserPlus className="size-4" aria-hidden /> Ask your clinic owner to add it from Settings → Add-ons.
              </p>
            )}
            <p className="text-xs">The numbers behind this card are a sample, not your clinic&apos;s data.</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
