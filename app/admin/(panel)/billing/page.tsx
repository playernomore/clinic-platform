import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Hourglass, Wallet } from "lucide-react";

import { ProofReview } from "@/components/admin/proof-review";
import { StatCard } from "@/components/admin/stat-card";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { getBillingOverview, type BillingAccount, type BillingProduct, type BillingState } from "@/lib/admin/billing";
import { INVENTORY_SHOWN, PRODUCTS } from "@/lib/admin/products";
import { formatManilaDate } from "@/lib/format";
import { listPendingProofs } from "@/lib/subscription/proofs";
import { formatManilaDay, formatPhp, methodLabel } from "@/lib/subscription/rules";
import { currentTime } from "@/lib/time";
import { cn, formatPeso } from "@/lib/utils";

export const metadata: Metadata = { title: "Billing · VELTY Solutions Control Panel" };

const BILLING_PRODUCTS: BillingProduct[] = INVENTORY_SHOWN ? ["care", "studio", "inventory"] : ["care", "studio"];
const DAY_MS = 86_400_000;

function isBillingProduct(value: unknown): value is BillingProduct {
  return typeof value === "string" && (BILLING_PRODUCTS as string[]).includes(value);
}

export default function AdminBillingPage({ searchParams }: PageProps<"/admin/billing">) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Billing</h1>
        <p className="mt-1 text-muted-foreground">
          Who pays what across VELTY Care and VELTYStudio, at launch prices with add-ons. Trials show what
          they will pay once they convert.
        </p>
      </div>
      <Suspense fallback={null}>
        <PaymentProofs />
      </Suspense>
      <Suspense fallback={<p className="text-muted-foreground">Loading billing…</p>}>
        <Billing searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Billing({ searchParams }: { searchParams: PageProps<"/admin/billing">["searchParams"] }) {
  const raw = (await searchParams).product;
  const product = isBillingProduct(raw) ? raw : null;
  const admin = await requirePlatformAdmin();
  const now = currentTime();
  const billing = await getBillingOverview(admin, now);

  const paying = billing.accounts.filter((account) => account.state === "paying");
  const monthly = (rows: BillingAccount[]) => rows.reduce((sum, account) => sum + account.monthlyPhp, 0);
  const perProduct = BILLING_PRODUCTS.map((key) => `${PRODUCTS[key].name} ${formatPeso(monthly(paying.filter((a) => a.product === key)))}`);
  const converting = billing.accounts.filter(
    (account) =>
      (account.state === "trial" || account.state === "grace") &&
      account.periodEndsAt &&
      account.periodEndsAt.getTime() - now.getTime() <= 7 * DAY_MS,
  );
  const unpaidTotal = billing.unpaid.reduce((sum, invoice) => sum + invoice.total_php, 0);
  const oldestUnpaidDays = billing.unpaid.length
    ? Math.floor((now.getTime() - new Date(billing.unpaid[0].created_at).getTime()) / DAY_MS)
    : 0;
  const collected = billing.paidThisMonth.reduce((sum, invoice) => sum + invoice.total_php, 0);
  const rows = product ? billing.accounts.filter((account) => account.product === product) : billing.accounts;

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          icon={<Wallet className="size-4" aria-hidden />}
          label="Monthly fees (paying accounts)"
          value={formatPeso(monthly(paying))}
          note={perProduct.join(" · ")}
        />
        <StatCard
          icon={<Hourglass className="size-4" aria-hidden />}
          label="Converting in 7 days"
          value={formatPeso(monthly(converting))}
          note={`${converting.length} trial${converting.length === 1 ? "" : "s"} or grace accounts`}
          href="/admin/trials"
        />
        <StatCard
          icon={<AlertCircle className="size-4" aria-hidden />}
          label="Unpaid invoices"
          value={formatPeso(unpaidTotal)}
          note={
            billing.unpaid.length
              ? `${billing.unpaid.length} sent · oldest ${oldestUnpaidDays} day${oldestUnpaidDays === 1 ? "" : "s"} ago`
              : "Nothing outstanding"
          }
          href="/admin/quotes"
        />
        <StatCard
          icon={<CheckCircle2 className="size-4" aria-hidden />}
          label="Collected this month"
          value={formatPeso(collected)}
          note={`${billing.paidThisMonth.length} invoice${billing.paidThisMonth.length === 1 ? "" : "s"} marked paid`}
        />
      </div>

      {billing.studioError && (
        <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          VELTYStudio accounts are missing: {billing.studioError}
        </p>
      )}
      {INVENTORY_SHOWN && !billing.inventoryConnected && (
        <p className="rounded-md border px-3 py-2 text-sm text-muted-foreground">
          VELTY Inventory is not connected, so its stores are not counted.
        </p>
      )}

      <Card className="gap-0 py-0">
        <CardHeader className="flex flex-wrap items-center justify-between gap-2 border-b py-4">
          <CardTitle className="text-base">Accounts</CardTitle>
          <nav aria-label="Filter by app" className="flex flex-wrap gap-2">
            <FilterChip href="/admin/billing" label="All apps" on={!product} />
            {BILLING_PRODUCTS.map((key) => (
              <FilterChip key={key} href={`/admin/billing?product=${key}`} label={PRODUCTS[key].name} on={product === key} />
            ))}
          </nav>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground uppercase">
              <tr>
                <th className="px-4 py-3 font-medium">Account</th>
                <th className="px-4 py-3 font-medium">App</th>
                <th className="px-4 py-3 font-medium">Package & add-ons</th>
                <th className="px-4 py-3 text-right font-medium">Per month</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Last invoice</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-muted-foreground">
                    No accounts yet.
                  </td>
                </tr>
              )}
              {rows.map((account) => (
                <tr key={`${account.product}-${account.id}`} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="px-4 py-3">
                    <Link href={account.href} className="font-medium hover:underline">
                      {account.name}
                    </Link>
                    <p className="text-xs text-muted-foreground">{account.address}</p>
                  </td>
                  <td className="px-4 py-3">{PRODUCTS[account.product].name}</td>
                  <td className="px-4 py-3">
                    {account.packageName}
                    {account.addons.length > 0 && (
                      <p className="text-xs text-muted-foreground">+ {account.addons.join(", ")}</p>
                    )}
                  </td>
                  <td
                    className={cn(
                      "px-4 py-3 text-right tabular-nums",
                      account.state !== "paying" && "text-muted-foreground",
                    )}
                  >
                    {formatPeso(account.monthlyPhp)}
                  </td>
                  <td className="px-4 py-3">
                    <StateBadge state={account.state} endsAt={account.periodEndsAt} now={now} />
                  </td>
                  <td className="px-4 py-3">
                    {account.lastInvoice ? (
                      <Link href={`/admin/quotes/${account.lastInvoice.id}`} className="hover:underline">
                        {account.lastInvoice.invoice_no}
                        <span className="block text-xs text-muted-foreground">
                          {account.lastInvoice.status === "paid" ? "Paid" : account.lastInvoice.status === "sent" ? "Unpaid" : "Draft"} ·{" "}
                          {formatManilaDate(account.lastInvoice.paid_at ?? account.lastInvoice.created_at)}
                        </span>
                      </Link>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        {account.product === "care" ? "None yet" : "Not tracked here yet"}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Unpaid invoices</CardTitle>
          <CardDescription>Sent and not yet marked paid, oldest first. Mark them paid on the invoice page.</CardDescription>
        </CardHeader>
        <CardContent>
          {billing.unpaid.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing outstanding.</p>
          ) : (
            <ul className="divide-y text-sm">
              {billing.unpaid.map((invoice) => {
                const days = Math.floor((now.getTime() - new Date(invoice.created_at).getTime()) / DAY_MS);
                return (
                  <li key={invoice.id} className="flex items-center justify-between gap-2 py-2">
                    <span className="min-w-0">
                      <Link href={`/admin/quotes/${invoice.id}`} className="font-medium hover:underline">
                        {invoice.invoice_no} · {invoice.bill_to_name}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        Issued {formatManilaDate(invoice.created_at)} · {days} day{days === 1 ? "" : "s"} ago
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="tabular-nums">{formatPeso(invoice.total_php)}</span>
                      {days > 14 && <Badge variant="destructive">Overdue</Badge>}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">
        Fees use launch prices from each app&apos;s package list. Invoices come from Quotes, which covers VELTY Care clinics
        only for now. An invoice counts as overdue 14 days after it was issued.
      </p>
    </>
  );
}

function StateBadge({ state, endsAt, now }: { state: BillingState; endsAt: Date | null; now: Date }) {
  const days = endsAt ? Math.max(0, Math.ceil((endsAt.getTime() - now.getTime()) / DAY_MS)) : 0;
  const left = `${days} day${days === 1 ? "" : "s"} left`;
  const styles: Record<BillingState, { label: string; className: string }> = {
    paying: { label: "Paying", className: "border-emerald-300 bg-emerald-50 text-emerald-900" },
    trial: { label: `Trial · ${left}`, className: "border-sky-300 bg-sky-50 text-sky-900" },
    grace: { label: `Grace · ${left}`, className: "border-amber-300 bg-amber-50 text-amber-900" },
    locked: { label: "Trial ended", className: "border-red-300 bg-red-50 text-red-900" },
    suspended: { label: "Suspended", className: "" },
  };
  return (
    <Badge variant="outline" className={styles[state].className}>
      {styles[state].label}
    </Badge>
  );
}

function FilterChip({ href, label, on }: { href: string; label: string; on: boolean }) {
  return (
    <Link
      href={href}
      aria-current={on ? "page" : undefined}
      className={
        on
          ? "rounded-full border border-foreground bg-foreground px-3 py-1 text-xs font-medium text-background"
          : "rounded-full border px-3 py-1 text-xs font-medium text-muted-foreground hover:text-foreground"
      }
    >
      {label}
    </Link>
  );
}

/** 030: GCash / bank proofs that VELTY Care clinic owners sent from /settings/billing. */
async function PaymentProofs() {
  const admin = await requirePlatformAdmin();
  if (admin.mode === "demo") return null;
  const proofs = await listPendingProofs();
  if (!proofs.length) return null;
  return (
    <Card className="border-amber-300">
      <CardHeader>
        <CardTitle>
          Payment proofs to review <Badge variant="secondary">{proofs.length}</Badge>
        </CardTitle>
        <CardDescription>
          VELTY Care clinics that paid by GCash, Maya or bank transfer. Check the reference in the account, then
          approve to start their paid period and send the receipt.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y rounded-lg border">
          {proofs.map((p) => {
            const paidOn = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date(p.paid_at ?? p.created_at));
            const off = Math.abs(Number(p.amount_php) - p.quoted_php) >= 0.005;
            return (
              <li key={p.id} className="space-y-3 p-4 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">
                      <Link href={`/admin/clinics/${p.clinic_id}`} className="underline">
                        {p.clinic_name}
                      </Link>{" "}
                      · Package {p.plan_tier} · {p.cycle === "annual" ? "12 months" : "1 month"}
                    </p>
                    <p className="text-muted-foreground">
                      {formatPhp(Number(p.amount_php))} by {methodLabel(p.method)} · ref. {p.reference} · paid{" "}
                      {formatManilaDay(p.paid_at ?? p.created_at)} · sent {formatManilaDay(p.created_at)}
                    </p>
                    {off && (
                      <p className="text-amber-800">
                        Quote was {formatPhp(p.quoted_php)}; they entered {formatPhp(Number(p.amount_php))}.
                      </p>
                    )}
                    {p.note && <p className="text-muted-foreground">Note: {p.note}</p>}
                  </div>
                  <a
                    href={`/api/admin/subscription-proofs/${p.id}`}
                    target="_blank"
                    rel="noopener"
                    className="font-medium text-blue-700 underline"
                  >
                    View proof
                  </a>
                </div>
                <ProofReview paymentId={p.id} amountPhp={Number(p.amount_php)} paidOn={paidOn} />
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
