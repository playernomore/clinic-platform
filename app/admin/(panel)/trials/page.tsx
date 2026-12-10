import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";

import { ProductHeader } from "@/components/admin/product-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import {
  PRODUCTS,
  PRODUCT_ORDER,
  isProductKey,
  type ProductKey,
} from "@/lib/admin/products";
import {
  CONVERTED_LOOKBACK_DAYS,
  listAllTrials,
  type ConvertedRow,
  type TrialRow,
} from "@/lib/admin/trials";
import { currentTime } from "@/lib/time";
import { formatTrialDate } from "@/lib/trial";
import { formatPeso } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Free trials · VELTY Solutions Control Panel",
};

export default function AdminTrialsPage({
  searchParams,
}: PageProps<"/admin/trials">) {
  return (
    <div className="space-y-6">
      <Suspense
        fallback={<p className="text-muted-foreground">Loading trials…</p>}
      >
        <TrialsView searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function TrialsView({
  searchParams,
}: {
  searchParams: PageProps<"/admin/trials">["searchParams"];
}) {
  const raw = (await searchParams).product;
  const product = isProductKey(raw) && PRODUCTS[raw].hasTrials ? raw : null;
  return (
    <>
      {product ? (
        <ProductHeader
          product={product}
          active="trials"
          description={`Free trials on ${PRODUCTS[product].name}: 14 days free, then 7 days of grace, then locked. Call grace accounts first.`}
        />
      ) : (
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Free trials
          </h1>
          <p className="mt-1 text-muted-foreground">
            Every free trial across VELTY apps: 14 days free, then 7 days of
            grace, then locked. Accounts in grace and trials about to end come
            first: call them before they lapse.
          </p>
        </div>
      )}
      <nav aria-label="Filter by app" className="flex flex-wrap gap-2">
        <FilterChip href="/admin/trials" label="All apps" on={!product} />
        {PRODUCT_ORDER.filter((key) => PRODUCTS[key].hasTrials).map((key) => (
          <FilterChip
            key={key}
            href={`/admin/trials?product=${key}`}
            label={PRODUCTS[key].name}
            on={product === key}
          />
        ))}
      </nav>
      <TrialsTable product={product} />
    </>
  );
}

function FilterChip({
  href,
  label,
  on,
}: {
  href: string;
  label: string;
  on: boolean;
}) {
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

async function TrialsTable({ product }: { product: ProductKey | null }) {
  const admin = await requirePlatformAdmin();
  const now = currentTime();
  const all = await listAllTrials(admin, now);
  const studioError = product === "care" ? null : all.studioError;
  const rows = product
    ? all.rows.filter((row) => row.product === PRODUCTS[product].name)
    : all.rows;
  const converted = product
    ? all.converted.filter((row) => row.product === PRODUCTS[product].name)
    : all.converted;
  const running = rows.filter((row) => row.state === "running");
  const counts = [
    {
      label: "On trial",
      value: running.length,
      note: `${running.filter((row) => row.daysLeft <= 3).length} ending in 3 days`,
    },
    {
      label: "In grace",
      value: rows.filter((row) => row.state === "grace").length,
      note: "call these first",
    },
    {
      label: "Locked or paused",
      value: rows.filter((row) => row.state === "ended").length,
      note: "trial over, not paying",
    },
    {
      label: "Converted",
      value: converted.length,
      note:
        formatPeso(converted.reduce((sum, row) => sum + row.monthlyPhp, 0)) +
        "/mo",
    },
  ];
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {counts.map((count) => (
          <Card key={count.label} className="gap-1 px-4 py-3">
            <p className="text-xs text-muted-foreground">{count.label}</p>
            <p className="text-2xl font-semibold tabular-nums">{count.value}</p>
            <p className="text-xs text-muted-foreground">{count.note}</p>
          </Card>
        ))}
      </div>
      {studioError && (
        <p
          role="alert"
          className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"
        >
          VELTYStudio trials are missing: {studioError}
        </p>
      )}
      <Card className="gap-0 py-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground uppercase">
              <tr>
                <th className="px-4 py-3 font-medium">Account</th>
                <th className="px-4 py-3 font-medium">App</th>
                <th className="px-4 py-3 font-medium">Package</th>
                <th className="px-4 py-3 font-medium">Trial ends</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-6 text-center text-muted-foreground"
                  >
                    No free trials right now.
                  </td>
                </tr>
              )}
              {rows.map((row) => (
                <tr
                  key={`${row.product}-${row.id}`}
                  className="border-b last:border-0 hover:bg-muted/30"
                >
                  <td className="px-4 py-3">
                    <Link
                      href={row.href}
                      className="font-medium hover:underline"
                    >
                      {row.name}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {row.address}
                    </p>
                  </td>
                  <td className="px-4 py-3">{row.product}</td>
                  <td className="px-4 py-3">
                    {row.packageName}
                    <p className="text-xs text-muted-foreground">
                      {formatPeso(row.monthlyPhp)}/mo if converted
                    </p>
                  </td>
                  <td className="px-4 py-3">{formatTrialDate(row.endsAt)}</td>
                  <td className="px-4 py-3">
                    <TrialStateBadge row={row} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="text-xs text-muted-foreground">
        Extend or convert a trial on the account&apos;s own page.
      </p>
      <ConvertedTable rows={converted} />
    </>
  );
}

function ConvertedTable({ rows }: { rows: ConvertedRow[] }) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-lg font-semibold">Converted to paid</h2>
        <p className="text-sm text-muted-foreground">
          VELTYCare trials converted in the last {CONVERTED_LOOKBACK_DAYS} days,
          and VELTYStudio studios that signed up for a trial and are now paying.
        </p>
      </div>
      <Card className="gap-0 py-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground uppercase">
              <tr>
                <th className="px-4 py-3 font-medium">Account</th>
                <th className="px-4 py-3 font-medium">App</th>
                <th className="px-4 py-3 font-medium">Package</th>
                <th className="px-4 py-3 font-medium">Converted</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td
                    colSpan={4}
                    className="px-4 py-6 text-center text-muted-foreground"
                  >
                    No converted trials yet.
                  </td>
                </tr>
              )}
              {rows.map((row) => (
                <tr
                  key={`${row.product}-${row.id}`}
                  className="border-b last:border-0 hover:bg-muted/30"
                >
                  <td className="px-4 py-3">
                    <Link
                      href={row.href}
                      className="font-medium hover:underline"
                    >
                      {row.name}
                    </Link>
                  </td>
                  <td className="px-4 py-3">{row.product}</td>
                  <td className="px-4 py-3">
                    {row.packageName}
                    <p className="text-xs text-muted-foreground">
                      {formatPeso(row.monthlyPhp)}/mo
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    <Badge
                      variant="outline"
                      className="border-emerald-300 bg-emerald-50 text-emerald-900"
                    >
                      Paid
                    </Badge>
                    {row.convertedAt && (
                      <span className="ml-2 text-xs text-muted-foreground">
                        {formatTrialDate(row.convertedAt)}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </section>
  );
}

function TrialStateBadge({ row }: { row: TrialRow }) {
  const days = `${row.daysLeft} day${row.daysLeft === 1 ? "" : "s"} left`;
  if (row.state === "grace") {
    return (
      <Badge
        variant="outline"
        className="border-amber-300 bg-amber-50 text-amber-900"
      >
        Grace · {days}
      </Badge>
    );
  }
  if (row.state === "ended") {
    return (
      <Badge variant="destructive">
        {row.product === "VELTYStudio" ? "Paused" : "Locked"}
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className={
        row.daysLeft <= 3
          ? "border-amber-300 bg-amber-50 text-amber-900"
          : "border-sky-300 bg-sky-50 text-sky-900"
      }
    >
      Trial · {days}
    </Badge>
  );
}
