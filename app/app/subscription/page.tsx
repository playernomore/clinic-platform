import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, Receipt, TriangleAlert } from "lucide-react";

import { PayForm, type CycleOption } from "@/components/subscription/pay-form";
import { PlanLimits, type PlanUsage } from "@/components/subscription/plan-limits";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireStaffContext } from "@/lib/staff/context";
import { listPayments, onlinePaymentsReady, quoteFor } from "@/lib/subscription/data";
import { formatManilaDay, formatPhp, methodLabel, subscriptionState, type SubscriptionState } from "@/lib/subscription/rules";
import { currentTime } from "@/lib/time";
import { PLANS } from "@/lib/plans";
import { getPriceList } from "@/lib/prices";
import { listStaff } from "@/lib/settings/data";
import { seatCounts } from "@/lib/settings/limits";
import type { StaffContext } from "@/lib/staff/context";
import { parseThemeConfig } from "@/lib/theme";

export const metadata: Metadata = { title: "Subscription" };

export default function SubscriptionPage({ searchParams }: PageProps<"/app/subscription">) {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Subscription</h1>
        <p className="mt-1 text-muted-foreground">Your VELTY Care package, what you pay, and your receipts.</p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <Subscription searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function statusLine(s: SubscriptionState): { tone: "ok" | "warn" | "bad"; text: string } {
  switch (s.state) {
    case "trial":
      return { tone: s.daysLeft <= 3 ? "warn" : "ok", text: `Free trial: ${s.daysLeft} day${s.daysLeft === 1 ? "" : "s"} left (ends ${formatManilaDay(s.endsAt)}). Pay now and your paid month starts when the trial ends.` };
    case "trial_grace":
      return { tone: "warn", text: `Your free trial ended on ${formatManilaDay(s.endsAt)}. Pay before ${formatManilaDay(s.locksAt)} to keep your website and booking on.` };
    case "trial_locked":
      return { tone: "bad", text: "Your free trial has ended. Pay to switch your website, booking and new records back on right away." };
    case "active":
      return { tone: s.renewSoon ? "warn" : "ok", text: `Paid until ${formatManilaDay(s.paidUntil)}${s.renewSoon ? `: renew now, ${s.daysLeft} day${s.daysLeft === 1 ? "" : "s"} left` : ""}.` };
    case "overdue":
      return { tone: "bad", text: `Your paid period ended on ${formatManilaDay(s.paidUntil)}. Pay before ${formatManilaDay(s.suspendsAt)} so your website and booking aren't paused.` };
    case "active_manual":
      return { tone: "ok", text: "Active. Your subscription is billed by VELTY directly; you can also pay here." };
    case "suspended":
      return { tone: "bad", text: "Your website and online booking are paused. Pay to switch them back on right away." };
  }
}

async function planUsage(ctx: StaffContext): Promise<PlanUsage> {
  const seats = seatCounts(await listStaff(ctx));
  return {
    doctors: seats.doctors,
    maxDoctors: ctx.clinic.max_doctors,
    staff: seats.staff,
    maxStaff: ctx.clinic.max_staff,
    branches: Math.max(1, parseThemeConfig(ctx.clinic.theme_config).branches.length),
    maxBranches: ctx.clinic.max_branches,
    storageUsedBytes: ctx.clinic.storage_used_bytes,
    storageQuotaBytes: ctx.clinic.storage_quota_bytes,
  };
}

async function Subscription({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [ctx, query] = await Promise.all([requireStaffContext(), searchParams]);
  if (ctx.role !== "owner") {
    return <p className="text-muted-foreground">Only the clinic owner can see and pay the subscription.</p>;
  }
  const now = currentTime();
  const s = subscriptionState(ctx.clinic, now);
  const line = statusLine(s);
  const plan = PLANS[ctx.clinic.plan_tier];

  const [usage, prices] = await Promise.all([planUsage(ctx), getPriceList()]);
  const monthlyPrices = { A: prices.care.A.monthly, B: prices.care.B.monthly, C: prices.care.C.monthly };

  if (ctx.mode === "demo") {
    return (
      <>
      <PlanLimits tier={ctx.clinic.plan_tier} usage={usage} canUpgrade={false} monthlyPrices={monthlyPrices} />
      <Card>
        <CardHeader>
          <CardTitle>{plan.name} plan</CardTitle>
          <CardDescription>{line.text}</CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">This is the demo, so payments are switched off here.</CardContent>
      </Card>
      </>
    );
  }

  const ready = onlinePaymentsReady();
  const [monthly, annual, payments] = await Promise.all([
    quoteFor(ctx.clinic, "monthly"),
    quoteFor(ctx.clinic, "annual"),
    listPayments(ctx.clinic.id),
  ]);
  const options: CycleOption[] = [
    { id: "monthly", label: "Monthly", total: formatPhp(monthly.total), detail: "1 month. Renew each month." },
    { id: "annual", label: "Yearly", total: formatPhp(annual.total), detail: `12 months, about 15% off the package (${formatPhp(Math.round(annual.total / 12))}/mo).` },
  ];
  const justPaid = typeof query.paid === "string";
  const paidRow = justPaid ? payments.find((p) => p.id === query.paid) : undefined;

  return (
    <>
      {justPaid && (
        <div role="status" className="flex gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <CheckCircle2 className="size-5 shrink-0" aria-hidden />
          {paidRow?.status === "paid"
            ? `Payment received. Receipt ${paidRow.receipt_number} is below and on its way to your email.`
            : "Thank you! We're confirming your payment with PayMongo. This page updates within a minute; refresh to check."}
        </div>
      )}
      {query.cancelled && (
        <div role="status" className="rounded-lg border bg-muted/40 p-4 text-sm">
          Payment cancelled. Nothing was charged.
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>
            {plan.name} plan
          </CardTitle>
          <CardDescription
            className={line.tone === "bad" ? "text-red-700" : line.tone === "warn" ? "text-amber-800" : undefined}
          >
            {line.tone !== "ok" && <TriangleAlert className="mr-1 inline size-4 align-text-bottom" aria-hidden />}
            {line.text}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="text-sm">
            <p className="font-medium">What you pay each month</p>
            <ul className="mt-1 space-y-0.5 text-muted-foreground">
              {monthly.items.map((item) => (
                <li key={item.label} className="flex justify-between gap-4">
                  <span>{item.label.replace(/, 1 month$/, "")}</span>
                  <span>{formatPhp(item.amount_php)}</span>
                </li>
              ))}
            </ul>
          </div>
          {ready ? (
            <PayForm options={options} buttonLabel={s.state === "active" || s.state === "overdue" ? "Renew now" : "Pay now"} />
          ) : (
            <p className="rounded-lg border bg-muted/40 p-4 text-sm">
              Online payment is being switched on. To pay now by GCash or bank transfer, email{" "}
              <a className="font-medium underline" href="mailto:billing@veltysolutions.com">
                billing@veltysolutions.com
              </a>{" "}
              for the details, then{" "}
              <Link href="/settings/billing" className="font-medium underline">
                send your proof of payment
              </Link>
              . Your receipt appears here once we check it.
            </p>
          )}
          {ready && (
            <p className="text-sm">
              Paid by GCash or bank transfer instead?{" "}
              <Link href="/settings/billing" className="font-medium underline">
                Send your proof of payment
              </Link>
              .
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Want to change package or add features? See{" "}
            <Link href="/app/settings/addons" className="underline">
              Add-ons
            </Link>{" "}
            or contact us. By paying you agree to the{" "}
            <a href="https://veltysolutions.com/terms" className="underline">Terms of Service</a> and{" "}
            <a href="https://veltysolutions.com/refund-policy" className="underline">Refund Policy</a>.
          </p>
        </CardContent>
      </Card>

      <PlanLimits tier={ctx.clinic.plan_tier} usage={usage} canUpgrade monthlyPrices={monthlyPrices} />

      <Card>
        <CardHeader>
          <CardTitle>Payments and receipts</CardTitle>
        </CardHeader>
        <CardContent>
          {payments.filter((p) => p.status === "paid").length === 0 ? (
            <p className="text-sm text-muted-foreground">No payments yet.</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {payments
                .filter((p) => p.status === "paid")
                .map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">
                        {formatPhp(Number(p.amount_php))} · {p.cycle === "annual" ? "Yearly" : "Monthly"}{" "}
                        <Badge variant="secondary">{methodLabel(p.method)}</Badge>
                      </p>
                      <p className="text-muted-foreground">
                        {p.receipt_number} · paid {formatManilaDay(p.paid_at ?? p.created_at)} · covers{" "}
                        {formatManilaDay(p.period_start ?? p.created_at)} to {formatManilaDay(p.period_end ?? p.created_at)}
                      </p>
                    </div>
                    <Link href={`/app/subscription/receipts/${p.id}`} className="inline-flex items-center gap-1 font-medium text-blue-700 underline">
                      <Receipt className="size-4" aria-hidden /> Receipt
                    </Link>
                  </li>
                ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
