import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Banknote, Download, HandCoins, Lock, Percent, Receipt, ShieldCheck, Wallet } from "lucide-react";

import { BillTable } from "@/components/billing/bill-table";
import { VatToggle } from "@/components/billing/vat-toggle";
import { StatTile } from "@/components/reports/charts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { manilaNow } from "@/lib/booking/slots";
import { manilaBounds } from "@/lib/billing/csv";
import { hasBillingAddon, listBills } from "@/lib/billing/data";
import { BILL_FILTERS, billTotals, parseBillFilter, peso, type BillFilter } from "@/lib/billing/types";
import { ADDONS } from "@/lib/plans";
import { RANGE_PRESETS, parseRange, type ReportRange } from "@/lib/reports/range";
import { logAudit } from "@/lib/staff/audit";
import { requireStaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";

export const metadata: Metadata = { title: "Billing" };

export default function BillingPage({ searchParams }: PageProps<"/app/billing">) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight sm:text-3xl">
          <Receipt className="size-7" aria-hidden /> Billing
        </h1>
        <p className="mt-1 text-muted-foreground">
          Visit bills, Senior/PWD discounts and HMO claims. Bill a visit from the queue or the consult screen.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading bills…</p>}>
        <Billing searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function Billing({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [params, ctx] = await Promise.all([searchParams, requireStaffContext()]);
  const now = currentTime();
  if (!hasBillingAddon(ctx)) return <LockedPreview owner={ctx.role === "owner"} />;

  const range = parseRange(params, now, []);
  const filter = parseBillFilter(first(params.filter));
  const hmoParam = first(params.hmo);
  const hmo = hmoParam && hmoParam.length <= 80 ? hmoParam : null;
  const bounds = manilaBounds(range.from, range.to);
  const [bills, allInRange] = await Promise.all([
    listBills(ctx, bounds, filter, hmo, now),
    filter === "all" && !hmo ? null : listBills(ctx, bounds, "all", null, now),
  ]);
  const totals = billTotals(filter === "voided" ? (allInRange ?? bills) : bills);
  const hmos = [...new Set([...ctx.theme.hmos, ...(allInRange ?? bills).map((b) => b.hmo_provider).filter((h): h is string => !!h)])];
  await logAudit(ctx, "billing.viewed", "clinics", ctx.clinic.id, { from: range.from, to: range.to, filter }, now);

  const query = new URLSearchParams({ from: range.from, to: range.to, filter, ...(hmo ? { hmo } : {}) });
  const owner = ctx.role === "owner";

  return (
    <div className="space-y-6">
      <Filters range={range} filter={filter} hmo={hmo} hmos={hmos} csvHref={owner ? `/api/billing/export?${query}` : null} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile icon={<Banknote className="size-4" aria-hidden />} label="Charges" value={peso(totals.gross)} hint={`${totals.bills} bills`} />
        <StatTile
          icon={<Wallet className="size-4" aria-hidden />}
          label="Collected from patients"
          value={peso(totals.collected)}
          hint={totals.balance > 0 ? `${peso(totals.balance)} still due` : "Nothing outstanding"}
        />
        <StatTile
          icon={<HandCoins className="size-4" aria-hidden />}
          label="HMO receivable"
          value={peso(totals.hmoReceivable)}
          hint={`${peso(totals.hmoPaid)} already paid by HMOs`}
        />
        <StatTile
          icon={<Percent className="size-4" aria-hidden />}
          label="Senior/PWD discounts"
          value={peso(totals.discounts + totals.vatExempt)}
          hint={`${totals.seniorPwdBills} bills${totals.vatExempt > 0 ? ` · ${peso(totals.vatExempt)} VAT exempt` : ""}`}
        />
      </div>
      <BillTable bills={bills} today={manilaNow(now).date} />
      {owner && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="size-4" aria-hidden /> Billing settings
            </CardTitle>
            <CardDescription>
              VAT-registered clinics also remove the 12% VAT for Senior/PWD patients before the 20% discount. Ask your
              accountant if unsure.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <VatToggle enabled={ctx.clinic.billing_vat_registered} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function Filters({
  range,
  filter,
  hmo,
  hmos,
  csvHref,
}: {
  range: ReportRange;
  filter: BillFilter;
  hmo: string | null;
  hmos: string[];
  csvHref: string | null;
}) {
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
      <div className="space-y-1.5">
        <Label htmlFor="filter">Show</Label>
        <NativeSelect id="filter" name="filter" defaultValue={filter}>
          {BILL_FILTERS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </NativeSelect>
      </div>
      {hmos.length > 0 && (
        <div className="space-y-1.5">
          <Label htmlFor="hmo">HMO</Label>
          <NativeSelect id="hmo" name="hmo" defaultValue={hmo ?? ""}>
            <option value="">All</option>
            {hmos.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="from">From (custom)</Label>
        <Input id="from" type="date" name="from" defaultValue={range.from} className="w-40" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="to">To (custom)</Label>
        <Input id="to" type="date" name="to" defaultValue={range.to} className="w-40" />
      </div>
      <Button type="submit" variant="outline">
        Show
      </Button>
      {csvHref && (
        <Button asChild variant="outline" size="sm" className="ml-auto">
          <a href={csvHref}>
            <Download aria-hidden /> CSV
          </a>
        </Button>
      )}
    </form>
  );
}

function LockedPreview({ owner }: { owner: boolean }) {
  const sample = [
    ["Charges", "₱148,600.00", "212 bills"],
    ["Collected from patients", "₱96,240.00", "₱1,800.00 still due"],
    ["HMO receivable", "₱38,400.00", "₱11,200.00 already paid by HMOs"],
    ["Senior/PWD discounts", "₱4,960.00", "31 bills"],
  ];
  return (
    <div className="relative">
      <div aria-hidden className="pointer-events-none grid gap-3 opacity-40 blur-[2px] select-none sm:grid-cols-2 lg:grid-cols-4">
        {sample.map(([label, value, hint]) => (
          <StatTile key={label} label={label} value={value} hint={hint} />
        ))}
        <div className="h-64 rounded-xl border bg-card sm:col-span-2 lg:col-span-4" />
      </div>
      <div className="absolute inset-x-0 top-8 flex justify-center px-4">
        <Card className="max-w-md shadow-lg">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Lock className="size-5" aria-hidden /> Billing is an add-on
            </CardTitle>
            <CardDescription>
              Bill each visit with OR numbers, let the system compute the Senior/PWD 20% discount, and track what each
              HMO still owes you, with CSV for your accountant. {ADDONS.billing.priceLabel} on top of your package.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            {owner ? (
              <Button asChild>
                <Link href="/app/settings/addons#addon_billing">Add Billing from Add-ons</Link>
              </Button>
            ) : (
              <p>Ask your clinic owner to add it from Settings → Add-ons.</p>
            )}
            <p className="text-xs">The numbers behind this card are a sample, not your clinic&apos;s data.</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
