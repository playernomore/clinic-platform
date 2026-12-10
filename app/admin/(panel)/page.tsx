import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Boxes,
  Building2,
  Camera,
  FileText,
  Hourglass,
  Inbox,
  UtensilsCrossed,
  Wallet,
} from "lucide-react";

import { ProductIcon } from "@/components/admin/product-header";
import { StatCard } from "@/components/admin/stat-card";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { DEMOS } from "@/lib/admin/demos";
import { listClinics } from "@/lib/admin/data";
import { countNewLeads } from "@/lib/admin/leads";
import { listInvoices } from "@/lib/admin/quotes";
import { listAllTrials } from "@/lib/admin/trials";
import { inventorySource, listStores } from "@/lib/inventory/data";
import { storeMonthlyFee } from "@/lib/inventory/plans";
import { PLANS } from "@/lib/plans";
import {
  STUDIO_PLANS,
  isStudioConnected,
  listControlStudios,
} from "@/lib/products/studio";
import { currentTime } from "@/lib/time";
import { formatTrialDate } from "@/lib/trial";
import { formatPeso } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Overview · VELTY Solutions Control Panel",
};

/** VELTY Solutions Control Panel home: every app at a glance. */
export default function AdminOverviewPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
          Overview
        </h1>
        <p className="mt-1 text-muted-foreground">
          VELTYCare, VELTYStudio, VELTY Inventory, VELTY Dine and VELTY Hotel at
          a glance.
        </p>
      </div>
      <Suspense
        fallback={<p className="text-muted-foreground">Loading overview…</p>}
      >
        <Overview />
      </Suspense>
    </div>
  );
}

async function Overview() {
  const admin = await requirePlatformAdmin();
  const now = currentTime();
  const inventoryOn = inventorySource(admin) !== null;
  const [clinics, studios, trials, newLeads, invoices, stores] =
    await Promise.all([
      listClinics(admin, now),
      isStudioConnected() ? listControlStudios(admin) : Promise.resolve(null),
      listAllTrials(admin, now),
      countNewLeads(admin),
      listInvoices(admin),
      inventoryOn ? listStores(admin).catch(() => null) : Promise.resolve(null),
    ]);

  const payingClinics = clinics.filter((clinic) => clinic.status === "active");
  const careMonthly = payingClinics.reduce(
    (sum, clinic) => sum + PLANS[clinic.plan_tier].launchPricePhp,
    0,
  );
  const studioRows = studios?.ok ? studios.data : [];
  const payingStudios = studioRows.filter(
    (studio) => studio.status === "active" && !studio.trial_ends_at,
  );
  const studioMonthly = payingStudios.reduce(
    (sum, studio) => sum + STUDIO_PLANS[studio.plan_tier].launchPricePhp,
    0,
  );
  const storeRows = stores ?? [];
  const inventoryMonthly = storeRows.reduce(
    (sum, store) => sum + storeMonthlyFee(store),
    0,
  );
  const unpaid = invoices.filter(
    (invoice) => invoice.kind === "invoice" && invoice.status === "sent",
  );
  const unpaidTotal = unpaid.reduce(
    (sum, invoice) => sum + invoice.total_php,
    0,
  );
  const urgent = trials.rows.filter(
    (row) =>
      row.state === "grace" || (row.state === "running" && row.daysLeft <= 3),
  );

  const studioNote =
    studios === null
      ? "not connected yet"
      : studios.ok
        ? `${payingStudios.length} paying`
        : "could not load";

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          icon={<Wallet className="size-4" aria-hidden />}
          label="Monthly fees (launch prices)"
          value={formatPeso(careMonthly + studioMonthly + inventoryMonthly)}
          note={`Care ${formatPeso(careMonthly)} · Studio ${formatPeso(studioMonthly)} · Inventory ${formatPeso(inventoryMonthly)}`}
        />
        <StatCard
          icon={<Hourglass className="size-4" aria-hidden />}
          label="Free trials"
          value={String(
            trials.rows.filter((row) => row.state !== "ended").length,
          )}
          note={
            urgent.length
              ? `${urgent.length} need a call now`
              : "none ending in 3 days"
          }
          href="/admin/trials"
        />
        <StatCard
          icon={<Inbox className="size-4" aria-hidden />}
          label="New leads"
          value={String(newLeads)}
          href="/admin/leads"
        />
        <StatCard
          icon={<FileText className="size-4" aria-hidden />}
          label="Unpaid invoices"
          value={String(unpaid.length)}
          note={
            unpaid.length ? `${formatPeso(unpaidTotal)} outstanding` : undefined
          }
          href="/admin/quotes"
        />
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <ProductCard
          icon={<Building2 className="size-5" aria-hidden />}
          name="VELTYCare"
          tagline="Clinics and doctors"
          href="/admin/clinics"
          lines={[
            `${clinics.length} clinic${clinics.length === 1 ? "" : "s"}`,
            `${payingClinics.length} paying · ${clinics.filter((c) => c.status === "trial").length} on trial · ${clinics.filter((c) => c.status === "suspended").length} suspended`,
          ]}
        />
        <ProductCard
          icon={<Camera className="size-5" aria-hidden />}
          name="VELTYStudio"
          tagline="Photographers and studios"
          href="/admin/studios"
          lines={
            studios?.ok
              ? [
                  `${studioRows.length} studio${studioRows.length === 1 ? "" : "s"}`,
                  `${payingStudios.length} paying · ${studioRows.filter((s) => s.trial_ends_at).length} on trial · ${studioRows.filter((s) => s.status === "suspended").length} suspended`,
                ]
              : [
                  studioNote === "not connected yet"
                    ? "Not connected yet"
                    : "Could not load studios",
                  "Open VELTYStudio for setup steps",
                ]
          }
        />
        <ProductCard
          icon={<Boxes className="size-5" aria-hidden />}
          name="VELTY Inventory"
          tagline="Pharmacy and store stock and sales"
          href="/admin/inventory"
          lines={
            stores
              ? [
                  `${storeRows.length} store${storeRows.length === 1 ? "" : "s"}`,
                  `${storeRows.reduce((sum, store) => sum + store.pendingUpgrades, 0)} upgrade request(s) waiting`,
                ]
              : [
                  inventoryOn ? "Could not load stores" : "Not connected yet",
                  "Open VELTY Inventory for setup steps",
                ]
          }
        />
        <ProductCard
          icon={<UtensilsCrossed className="size-5" aria-hidden />}
          name="VELTY Dine"
          tagline="Cafés and restaurants"
          href="/admin/dine"
          lines={["Not launched yet", "Its section is ready for when it ships"]}
          soon
        />
        <ProductCard
          icon={<ProductIcon product="hotel" className="size-5" />}
          name="VELTY Hotel"
          tagline="Hotels, resorts and inns"
          href="/admin/hotel"
          lines={["Not launched yet", "Its section is ready for when it ships"]}
          soon
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Trials to call now</CardTitle>
            <CardDescription>
              In grace, or ending within 3 days, across all apps.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {urgent.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing urgent.</p>
            ) : (
              <ul className="divide-y text-sm">
                {urgent.slice(0, 8).map((row) => (
                  <li
                    key={`${row.product}-${row.id}`}
                    className="flex items-center justify-between gap-2 py-2"
                  >
                    <span className="min-w-0">
                      <Link
                        href={row.href}
                        className="font-medium hover:underline"
                      >
                        {row.name}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        {row.product} · {row.packageName} · trial ends{" "}
                        {formatTrialDate(row.endsAt)}
                      </span>
                    </span>
                    <Badge
                      variant="outline"
                      className="shrink-0 border-amber-300 bg-amber-50 text-amber-900"
                    >
                      {row.state === "grace" ? "Grace" : "Trial"} ·{" "}
                      {row.daysLeft} day{row.daysLeft === 1 ? "" : "s"} left
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <DemosCard />
      </div>
    </>
  );
}

/** Links into every public demo, for sales calls. Status is on the Health page. */
function DemosCard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Demos</CardTitle>
        <CardDescription>
          Fictional data that resets each Manila day. Up or down:{" "}
          <Link
            href="/admin/health"
            className="underline hover:text-foreground"
          >
            Health
          </Link>
          .
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {DEMOS.map((demo) => (
          <div key={demo.product}>
            <p className="font-medium">{demo.product}</p>
            <p className="text-xs text-muted-foreground">{demo.note}</p>
            <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
              {demo.links.map((link) => (
                <li key={link.href}>
                  <a
                    href={link.href}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-0.5 text-xs font-medium hover:underline"
                  >
                    {link.label} <ArrowUpRight className="size-3" aria-hidden />
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function ProductCard({
  icon,
  name,
  tagline,
  href,
  lines,
  soon,
}: {
  icon: React.ReactNode;
  name: string;
  tagline: string;
  href: string;
  lines: string[];
  soon?: boolean;
}) {
  return (
    <Link
      href={href}
      className="group block rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <Card className="h-full transition-colors group-hover:bg-muted/30">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            {icon} {name}
            {soon && (
              <Badge variant="outline" className="ml-auto">
                Soon
              </Badge>
            )}
          </CardTitle>
          <CardDescription>{tagline}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-1 text-sm">
          {lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
          <p className="flex items-center gap-1 pt-2 text-xs font-medium text-muted-foreground group-hover:text-foreground">
            Open <ArrowRight className="size-3" aria-hidden />
          </p>
        </CardContent>
      </Card>
    </Link>
  );
}
