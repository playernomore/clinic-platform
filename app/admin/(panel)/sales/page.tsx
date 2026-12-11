import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { BadgePercent, CalendarClock, Hourglass, TrendingDown, TrendingUp, UserPlus, Users, Wallet } from "lucide-react";

import { StackedBars, type BarSeries } from "@/components/admin/stacked-bars";
import { StatCard } from "@/components/admin/stat-card";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { loadGrowthData } from "@/lib/admin/growth";
import {
  ENDING_SOON_DAYS,
  GROWTH_PRODUCTS,
  buildGrowthReport,
  type Conversion,
  type EndingTrial,
  type GrowthAccount,
  type GrowthProduct,
  type MonthRow,
} from "@/lib/admin/growth-metrics";
import { leadStatusLabel } from "@/lib/admin/leads";
import { formatManilaDay } from "@/lib/format";
import { currentTime } from "@/lib/time";
import { formatPeso } from "@/lib/utils";
import type { LeadSource } from "@/types/database";

export const metadata: Metadata = { title: "Sales · VELTY Solutions Control Panel" };

/** Fixed colour per app (categorical slots 1 to 3, checked for colour-blind contrast). */
const COLOR: Record<GrowthProduct, string> = { care: "#257de0", studio: "#f47230", erp: "#00b894" };
const RANGES = [6, 12, 24] as const;
const SOURCE_LABEL: Record<LeadSource, string> = {
  website: "Website form (Clinic App)",
  trial: "Free-trial sign-up (Clinic App)",
  manual: "Added by VELTY staff",
};

function isGrowthProduct(value: unknown): value is GrowthProduct {
  return GROWTH_PRODUCTS.some((p) => p.key === value);
}

export default function AdminSalesPage({ searchParams }: PageProps<"/admin/sales">) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Sales</h1>
        <p className="mt-1 text-muted-foreground">
          Trials, conversions, paying customers and monthly recurring revenue across the Clinic App, Photo Studio App and
          Business Management App.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading sales numbers…</p>}>
        <Growth searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function pct(value: number | null): string {
  return value === null ? "–" : `${Math.round(value * 100)}%`;
}

function change(now: number, before: number, format: (n: number) => string): string {
  if (!before) return now ? `last month ${format(0)}` : "none last month either";
  const diff = Math.round(((now - before) / before) * 100);
  return `${diff >= 0 ? "+" : ""}${diff}% vs last month (${format(before)})`;
}

function conversionNote(c: Conversion): string {
  return c.decided ? `${c.converted} of ${c.decided} finished trials paid` : "No trial has finished yet";
}

async function Growth({ searchParams }: { searchParams: PageProps<"/admin/sales">["searchParams"] }) {
  const query = await searchParams;
  const app = isGrowthProduct(query.app) ? query.app : null;
  const rangeRaw = Number(query.months);
  const range = (RANGES as readonly number[]).includes(rangeRaw) ? rangeRaw : 12;
  const admin = await requirePlatformAdmin();
  const now = currentTime();
  const data = await loadGrowthData(admin, now);

  const accounts = app ? data.accounts.filter((a) => a.product === app) : data.accounts;
  const payments = app ? data.payments.filter((p) => p.product === app) : data.payments;
  const report = buildGrowthReport(accounts, payments, now, range);
  const t = report.total;
  const series: BarSeries[] = GROWTH_PRODUCTS.filter((p) => !app || p.key === app).map((p) => ({
    key: p.key,
    name: p.name,
    color: COLOR[p.key],
  }));
  const columns = (pick: (m: MonthRow) => Record<GrowthProduct, number>) =>
    report.months.map((m) => ({ label: m.label, values: pick(m) }));
  const sum = (r: Record<GrowthProduct, number>) => series.reduce((n, s) => n + r[s.key as GrowthProduct], 0);
  const href = (next: { app?: GrowthProduct | null; months?: number }) => {
    const params = new URLSearchParams();
    const a = next.app === undefined ? app : next.app;
    const m = next.months ?? range;
    if (a) params.set("app", a);
    if (m !== 12) params.set("months", String(m));
    const qs = params.toString();
    return `/admin/sales${qs ? `?${qs}` : ""}`;
  };
  const planRows = report.plans.filter((p) => !app || p.product === app);
  const planMrr = planRows.reduce((n, p) => n + p.mrrPhp, 0);
  const problems = Object.entries(data.problems).filter(([key]) => !app || key === app);

  return (
    <>
      <nav aria-label="Filters" className="flex flex-wrap items-center gap-2">
        <FilterChip href={href({ app: null })} label="All apps" on={!app} />
        {GROWTH_PRODUCTS.map((p) => (
          <FilterChip key={p.key} href={href({ app: p.key })} label={p.name} on={app === p.key} dot={COLOR[p.key]} />
        ))}
        <span aria-hidden className="mx-1 h-5 w-px bg-border" />
        {RANGES.map((m) => (
          <FilterChip key={m} href={href({ months: m })} label={`${m} months`} on={range === m} />
        ))}
      </nav>

      {problems.map(([key, message]) => (
        <p key={key} role="alert" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {GROWTH_PRODUCTS.find((p) => p.key === key)?.name}: {message}
        </p>
      ))}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          icon={<Wallet className="size-4" aria-hidden />}
          label="Monthly recurring revenue"
          value={formatPeso(t.mrrPhp)}
          note={`${change(t.mrrPhp, report.mrrLastMonth, formatPeso)} · ${formatPeso(t.mrrPhp * 12)} a year`}
          href="/admin/billing"
        />
        <StatCard
          icon={<Users className="size-4" aria-hidden />}
          label="Paying accounts"
          value={String(t.paying)}
          note={t.overdue ? `${t.overdue} overdue (in grace)` : "None overdue"}
          href="/admin/billing"
        />
        <StatCard
          icon={<Hourglass className="size-4" aria-hidden />}
          label="Active free trials"
          value={String(t.trials)}
          note={`${report.endingSoon.length} end in the next ${ENDING_SOON_DAYS} days · ${t.trialEnded} ended without paying`}
          href="/admin/trials"
        />
        <StatCard
          icon={<BadgePercent className="size-4" aria-hidden />}
          label="Trial-to-paid"
          value={pct(t.conversion.rate)}
          note={conversionNote(t.conversion)}
        />
        <StatCard
          icon={<UserPlus className="size-4" aria-hidden />}
          label="Sign-ups this month"
          value={String(report.signupsThisMonth)}
          note={change(report.signupsThisMonth, report.signupsLastMonth, String)}
        />
        <StatCard
          icon={<TrendingUp className="size-4" aria-hidden />}
          label="Revenue this month"
          value={formatPeso(report.revenueThisMonth)}
          note={change(report.revenueThisMonth, report.revenueLastMonth, formatPeso)}
        />
        <StatCard
          icon={<TrendingDown className="size-4" aria-hidden />}
          label="Churn, last 30 days"
          value={pct(report.churnRate30d)}
          note={`${report.churned30d} paying account${report.churned30d === 1 ? "" : "s"} suspended or locked`}
        />
        <StatCard
          icon={<CalendarClock className="size-4" aria-hidden />}
          label="Days from sign-up to paying"
          value={report.medianDaysToPay === null ? "–" : String(report.medianDaysToPay)}
          note="Median, trials that paid"
        />
      </div>

      <EndingSoonCard trials={report.endingSoon.filter((e) => !app || e.account.product === app)} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Monthly recurring revenue</CardTitle>
            <CardDescription>MRR at the end of each month. This month shows today.</CardDescription>
          </CardHeader>
          <CardContent>
            <StackedBars label="Monthly recurring revenue" series={series} columns={columns((m) => m.mrr)} format={formatPeso} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Revenue collected per month</CardTitle>
            <CardDescription>Online payments, Mark paid records and paid invoices, by date paid.</CardDescription>
          </CardHeader>
          <CardContent>
            <StackedBars label="Revenue collected per month" series={series} columns={columns((m) => m.revenue)} format={formatPeso} />
          </CardContent>
        </Card>
      </div>

      <Card className="gap-0 py-0">
        <CardHeader className="border-b py-4">
          <CardTitle className="text-base">By app</CardTitle>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground uppercase">
              <tr>
                <th className="px-4 py-3 font-medium">App</th>
                <th className="px-4 py-3 text-right font-medium">Accounts</th>
                <th className="px-4 py-3 text-right font-medium">On trial</th>
                <th className="px-4 py-3 text-right font-medium">Paying</th>
                <th className="px-4 py-3 text-right font-medium">MRR</th>
                <th className="px-4 py-3 text-right font-medium">Trial-to-paid</th>
                <th className="px-4 py-3 text-right font-medium">Trials lost</th>
                <th className="px-4 py-3 text-right font-medium">Churned</th>
              </tr>
            </thead>
            <tbody>
              {report.products
                .filter((p) => !app || p.product === app)
                .map((p) => {
                  const info = GROWTH_PRODUCTS.find((g) => g.key === p.product)!;
                  return (
                    <tr key={p.product} className="border-b last:border-0">
                      <td className="px-4 py-3 font-medium">
                        <Link href={href({ app: p.product })} className="inline-flex items-center gap-2 hover:underline">
                          <span aria-hidden className="size-2.5 rounded-sm" style={{ background: COLOR[p.product] }} />
                          {info.name}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">{p.accounts}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{p.trials}</td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {p.paying}
                        {p.overdue > 0 && <span className="text-xs text-amber-700"> ({p.overdue} overdue)</span>}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">{formatPeso(p.mrrPhp)}</td>
                      <td className="px-4 py-3 text-right tabular-nums" title={conversionNote(p.conversion)}>
                        {pct(p.conversion.rate)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">{p.trialEnded}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{p.churned}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="gap-0 py-0">
        <CardHeader className="border-b py-4">
          <CardTitle className="text-base">By plan</CardTitle>
          <CardDescription>Who pays for each plan and what it brings in each month.</CardDescription>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground uppercase">
              <tr>
                <th className="px-4 py-3 font-medium">App</th>
                <th className="px-4 py-3 font-medium">Plan</th>
                <th className="px-4 py-3 text-right font-medium">Paying</th>
                <th className="px-4 py-3 text-right font-medium">On trial</th>
                <th className="px-4 py-3 text-right font-medium">MRR</th>
                <th className="px-4 py-3 text-right font-medium">Share of MRR</th>
              </tr>
            </thead>
            <tbody>
              {planRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-muted-foreground">
                    No accounts yet.
                  </td>
                </tr>
              ) : (
                planRows.map((row) => (
                  <tr key={`${row.product}:${row.plan}`} className="border-b last:border-0">
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-2">
                        <span aria-hidden className="size-2.5 rounded-sm" style={{ background: COLOR[row.product] }} />
                        {productName(row.product)}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-medium">{row.plan}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{row.paying}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{row.trials}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatPeso(row.mrrPhp)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{planMrr ? pct(row.mrrPhp / planMrr) : "–"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Sign-ups per month</CardTitle>
            <CardDescription>New accounts, self-serve and added by VELTY.</CardDescription>
          </CardHeader>
          <CardContent>
            <StackedBars label="Sign-ups per month" series={series} columns={columns((m) => m.signups)} />
          </CardContent>
        </Card>
        <SignupSourcesCard app={app} accounts={data.accounts} />
      </div>

      <Card className="gap-0 py-0">
        <CardHeader className="border-b py-4">
          <CardTitle className="text-base">Month by month</CardTitle>
          <CardDescription>The numbers behind the charts. Months are Philippine time.</CardDescription>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground uppercase">
              <tr>
                <th className="px-4 py-3 font-medium">Month</th>
                <th className="px-4 py-3 text-right font-medium">Sign-ups</th>
                <th className="px-4 py-3 text-right font-medium">Started paying</th>
                <th className="px-4 py-3 text-right font-medium">Churned</th>
                <th className="px-4 py-3 text-right font-medium">Revenue</th>
                <th className="px-4 py-3 text-right font-medium">MRR at month end</th>
              </tr>
            </thead>
            <tbody>
              {[...report.months].reverse().map((m) => (
                <tr key={m.label} className="border-b last:border-0">
                  <td className="px-4 py-2">{m.label}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{sum(m.signups)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{sum(m.newPaying)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{sum(m.churned)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatPeso(sum(m.revenue))}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatPeso(sum(m.mrr))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Leads</CardTitle>
            <CardDescription>
              Leads in the Control Panel by source. The Book a demo and Watch demo forms on veltysolutions.com are
              emailed to you and are not stored here yet.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {data.leads.total === 0 ? (
              <p className="text-sm text-muted-foreground">No leads yet.</p>
            ) : (
              <>
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted-foreground uppercase">
                    <tr>
                      <th className="py-1 font-medium">Source</th>
                      <th className="py-1 text-right font-medium">Last 90 days</th>
                      <th className="py-1 text-right font-medium">All time</th>
                      <th className="py-1 text-right font-medium">Won</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.leads.sources.map((row) => (
                      <tr key={row.source} className="border-t">
                        <td className="py-2">{SOURCE_LABEL[row.source] ?? row.source}</td>
                        <td className="py-2 text-right tabular-nums">{row.last90}</td>
                        <td className="py-2 text-right tabular-nums">{row.total}</td>
                        <td className="py-2 text-right tabular-nums">{row.won}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="text-xs text-muted-foreground">
                  Pipeline:{" "}
                  {data.leads.statuses.map((s) => `${leadStatusLabel(s.status)} ${s.count}`).join(" · ")}.{" "}
                  <Link href="/admin/leads" className="underline">
                    Open leads
                  </Link>
                </p>
              </>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">How these numbers work</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              <li>Active free trials: on the 14-day trial or its 7 days of grace, never paid.</li>
              <li>
                Trials ending soon: trials whose 14 days end, or whose 7 days of grace end (the account locks), in the
                next 7 days. Call these first.
              </li>
              <li>
                Paying: paid online, marked paid, or set up as paying by VELTY, and not suspended. Overdue means the paid
                period ended less than 7 days ago.
              </li>
              <li>
                Monthly recurring revenue: each paying account&apos;s last payment per month (a yearly payment counts as
                one twelfth). Accounts with no payment record count at their list price from the Plans page. Past months
                count a payment while its paid period plus 7 days of grace lasts.
              </li>
              <li>Trial-to-paid: trials that paid, out of trials that have finished. Trials still running are left out.</li>
              <li>Churn: paying accounts suspended or locked in the last 30 days, out of paying accounts plus those.</li>
              <li>Revenue: money recorded as received, in the month it was paid. Invoices count here but not in MRR.</li>
              <li>Your own business on the Business Management App is not counted.</li>
            </ul>
          </CardContent>
        </Card>
      </div>

    </>
  );
}

function FilterChip({ href, label, on, dot }: { href: string; label: string; on: boolean; dot?: string }) {
  return (
    <Link
      href={href}
      aria-current={on ? "page" : undefined}
      className={
        on
          ? "inline-flex items-center gap-1.5 rounded-full border border-foreground bg-foreground px-3 py-1 text-xs font-medium text-background"
          : "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium text-muted-foreground hover:text-foreground"
      }
    >
      {dot && <span aria-hidden className="size-2 rounded-full" style={{ background: dot }} />}
      {label}
    </Link>
  );
}

function productName(product: GrowthProduct): string {
  return GROWTH_PRODUCTS.find((g) => g.key === product)?.name ?? product;
}

function EndingSoonCard({ trials }: { trials: EndingTrial[] }) {
  const when = (e: EndingTrial) => (e.daysLeft <= 0 ? "Today" : e.daysLeft === 1 ? "Tomorrow" : `In ${e.daysLeft} days`);
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="border-b py-4">
        <CardTitle className="text-base">Trials ending soon</CardTitle>
        <CardDescription>
          Trials that end or lock in the next {ENDING_SOON_DAYS} days, soonest first. Call them before the date.
        </CardDescription>
      </CardHeader>
      {trials.length === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-muted-foreground">
          No trial ends in the next {ENDING_SOON_DAYS} days.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground uppercase">
              <tr>
                <th className="px-4 py-3 font-medium">Account</th>
                <th className="px-4 py-3 font-medium">App</th>
                <th className="px-4 py-3 font-medium">Plan</th>
                <th className="px-4 py-3 text-right font-medium">Price a month</th>
                <th className="px-4 py-3 font-medium">What happens</th>
                <th className="px-4 py-3 font-medium">When</th>
              </tr>
            </thead>
            <tbody>
              {trials.map((e) => (
                <tr key={`${e.account.product}:${e.account.id}`} className="border-b last:border-0">
                  <td className="px-4 py-3 font-medium">
                    <Link href={e.account.href} className="hover:underline">
                      {e.account.name}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-2">
                      <span aria-hidden className="size-2.5 rounded-sm" style={{ background: COLOR[e.account.product] }} />
                      {productName(e.account.product)}
                    </span>
                  </td>
                  <td className="px-4 py-3">{e.account.plan}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatPeso(e.account.listMonthlyPhp)}</td>
                  <td className="px-4 py-3">
                    {e.inGrace ? <span className="text-amber-700">Grace ends, account locks</span> : "Free trial ends"}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className={e.daysLeft <= 1 ? "font-medium text-amber-700" : undefined}>{when(e)}</span>
                    <span className="text-muted-foreground"> · {formatManilaDay(e.deadline)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function SignupSourcesCard({ app, accounts }: { app: GrowthProduct | null; accounts: GrowthAccount[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Where sign-ups come from</CardTitle>
        <CardDescription>Accounts by how they started.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y text-sm">
          {GROWTH_PRODUCTS.filter((p) => !app || p.key === app).map((p) => {
            const list = accounts.filter((a) => a.product === p.key);
            const self = list.filter((a) => a.source === "website_trial").length;
            return (
              <li key={p.key} className="flex items-center justify-between gap-2 py-2">
                <span className="inline-flex items-center gap-2">
                  <span aria-hidden className="size-2.5 rounded-sm" style={{ background: COLOR[p.key] }} />
                  {p.name}
                </span>
                <span className="text-muted-foreground tabular-nums">
                  {self} self-serve · {list.length - self} added by VELTY
                </span>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
