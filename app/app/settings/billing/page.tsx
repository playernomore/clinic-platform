import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, Clock, Receipt, XCircle } from "lucide-react";

import { ProofForm, type ProofCycleOption } from "@/components/subscription/proof-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PLANS } from "@/lib/plans";
import { requireStaffContext } from "@/lib/staff/context";
import { quoteFor } from "@/lib/subscription/data";
import { syncClinicPayments } from "@/lib/subscription/core-sync";
import { listClinicProofs } from "@/lib/subscription/proofs";
import { formatManilaDay, formatPhp, methodLabel, subscriptionQuote, subscriptionState } from "@/lib/subscription/rules";
import { getPriceList } from "@/lib/prices";
import { currentTime } from "@/lib/time";
import type { SubscriptionPaymentRow } from "@/types/database";

export const metadata: Metadata = { title: "Pay by GCash or bank" };

/** care.veltysolutions.com/settings/billing (030): pay by GCash or bank, then upload the proof for VELTY to check. */
export default function BillingSettingsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <p className="text-sm">
          <Link href="/app/subscription" className="text-muted-foreground underline">
            ← Subscription
          </Link>
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Renew by GCash, Maya or bank</h1>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
          <li>
            Send the amount below by GCash, Maya or bank transfer. Need our account details? Email{" "}
            <a className="font-medium underline" href="mailto:billing@veltysolutions.com">
              billing@veltysolutions.com
            </a>
            .
          </li>
          <li>Upload a screenshot of your receipt here.</li>
          <li>We check it within one business day and extend your subscription. Your receipt appears below.</li>
        </ol>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <Billing />
      </Suspense>
    </div>
  );
}

function ProofStatus({ proof }: { proof: SubscriptionPaymentRow }) {
  if (proof.status === "paid") {
    return (
      <Badge className="bg-emerald-100 text-emerald-900 hover:bg-emerald-100">
        <CheckCircle2 aria-hidden /> Approved
      </Badge>
    );
  }
  if (proof.status === "pending") {
    return (
      <Badge variant="secondary">
        <Clock aria-hidden /> Being checked
      </Badge>
    );
  }
  return (
    <Badge className="bg-red-100 text-red-900 hover:bg-red-100">
      <XCircle aria-hidden /> Not accepted
    </Badge>
  );
}

async function Billing() {
  const ctx = await requireStaffContext();
  if (ctx.role !== "owner") {
    return <p className="text-muted-foreground">Only the clinic owner can see billing and send payment proofs.</p>;
  }
  const demo = ctx.mode === "demo";
  // The demo has no database: quote the package price alone.
  const prices = demo ? (await getPriceList()).care[ctx.clinic.plan_tier] : null;
  const quote = (cycle: "monthly" | "annual") =>
    prices ? Promise.resolve(subscriptionQuote(ctx.clinic.plan_tier, cycle, [], prices)) : quoteFor(ctx.clinic, cycle);
  // A proof approved or refused in VELTY Admin since the last visit is applied before showing the list.
  if (!demo) await syncClinicPayments(ctx.clinic.id);
  const [monthly, annual, proofs] = await Promise.all([
    quote("monthly"),
    quote("annual"),
    demo ? Promise.resolve([] as SubscriptionPaymentRow[]) : listClinicProofs(ctx.clinic.id),
  ]);
  const options: ProofCycleOption[] = [
    { id: "monthly", label: "1 month", total: formatPhp(monthly.total), amount: monthly.total },
    { id: "annual", label: "12 months (about 15% off)", total: formatPhp(annual.total), amount: annual.total },
  ];
  const waiting = proofs.find((p) => p.status === "pending");
  const sub = subscriptionState(ctx.clinic, currentTime());
  const paidLine =
    sub.state === "active"
      ? `Paid until ${formatManilaDay(sub.paidUntil)}. Paying now adds time after that date.`
      : sub.state === "overdue"
        ? `Your paid period ended on ${formatManilaDay(sub.paidUntil)}. Pay now to keep your website and booking on.`
        : sub.state === "suspended"
          ? "Your website and online booking are paused. Pay to switch them back on."
          : sub.state === "active_manual"
            ? "Active. VELTY bills you directly."
            : `Free trial until ${formatManilaDay(sub.endsAt)}.`;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(currentTime());

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{PLANS[ctx.clinic.plan_tier].name} plan</CardTitle>
          <CardDescription>{paidLine}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="text-sm">
            <p className="font-medium">One month is made of</p>
            <ul className="mt-1 space-y-0.5 text-muted-foreground">
              {monthly.items.map((item) => (
                <li key={item.label} className="flex justify-between gap-4">
                  <span>{item.label.replace(/, 1 month$/, "")}</span>
                  <span className="tabular-nums">{formatPhp(item.amount_php)}</span>
                </li>
              ))}
              <li className="flex justify-between gap-4 border-t pt-1 font-medium text-foreground">
                <span>Total per month</span>
                <span className="tabular-nums">{formatPhp(monthly.total)}</span>
              </li>
            </ul>
            {monthly.items.length > 1 && (
              <p className="mt-2 text-xs text-muted-foreground">
                Add-ons you turn on are added to your next renewal. To remove one,{" "}
                <a className="underline" href="mailto:billing@veltysolutions.com">email us</a> before you renew.
              </p>
            )}
          </div>
          {demo ? (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">This is the demo, so sending proofs is switched off here.</p>
              <ProofForm options={options} today={today} disabled />
            </div>
          ) : waiting ? (
            <p role="status" className="rounded-lg border bg-muted/40 p-4 text-sm">
              We received your proof for {formatPhp(Number(waiting.amount_php))} on {formatManilaDay(waiting.created_at)} and
              are checking it, usually within one business day. You can send another one after it&apos;s reviewed.
            </p>
          ) : (
            <ProofForm options={options} today={today} />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Your payments</CardTitle>
        </CardHeader>
        <CardContent>
          {proofs.length === 0 ? (
            <p className="text-sm text-muted-foreground">None yet.</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {proofs.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {formatPhp(Number(p.amount_php))} · {p.cycle === "annual" ? "12 months" : "1 month"} · {methodLabel(p.method)}
                      <ProofStatus proof={p} />
                    </p>
                    <p className="text-muted-foreground">
                      Ref. {p.reference} · sent {formatManilaDay(p.created_at)}
                      {p.status === "failed" && p.failure_reason ? ` · ${p.failure_reason}` : ""}
                    </p>
                  </div>
                  {p.status === "paid" && (
                    <Link
                      href={`/app/subscription/receipts/${p.id}`}
                      className="inline-flex items-center gap-1 font-medium text-blue-700 underline"
                    >
                      <Receipt className="size-4" aria-hidden /> Receipt {p.receipt_number}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            Receipts from VELTY are acknowledgement receipts for your subscription, not BIR official receipts.
          </p>
        </CardContent>
      </Card>
    </>
  );
}
