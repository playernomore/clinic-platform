import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpCircle, ExternalLink, HardDrive, Store, Wallet } from "lucide-react";

import { ProductHeader } from "@/components/admin/product-header";
import { InventoryNotConnected } from "@/components/admin/inventory-not-connected";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { INVENTORY_ENABLED } from "@/lib/admin/products";
import { inventorySource, listStores } from "@/lib/inventory/data";
import {
  formatBranchLimit,
  hasLogbookAccess,
  INVENTORY_BUSINESS_NAMES,
  inventoryPlanLabel,
  storeBusinessType,
  storeMonthlyFee,
  storeUrl,
} from "@/lib/inventory/plans";
import { isInventoryConnected } from "@/lib/inventory/client";
import { getRootDomain, isDemoModeEnabled } from "@/lib/tenant";
import { cn, formatGigabytes, formatPeso } from "@/lib/utils";

export const metadata: Metadata = { title: "VELTY Inventory · VELTY Solutions Control Panel" };

export default function InventoryStoresPage() {
  return (
    <div className="space-y-6">
      <ProductHeader
        product="inventory"
        active="list"
        description="Every pharmacy and retail store on the VELTY Inventory POS: business type, package, counters, branches, storage and upgrade requests."
        status={
          !INVENTORY_ENABLED
            ? { label: "Disabled", tone: "warn" }
            : isDemoModeEnabled()
            ? { label: "Demo data", tone: "muted" }
            : isInventoryConnected()
              ? { label: "Connected", tone: "ok" }
              : { label: "Not connected", tone: "warn" }
        }
      />
      {!INVENTORY_ENABLED && (
        <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          VELTY Inventory is disabled and replaced by <Link href="/admin/erp" className="font-medium underline">VELTY ERP</Link>.
          It is hidden from the panel and no new stores can be added. Existing stores and their data are kept.
        </p>
      )}
      <Suspense fallback={<p className="text-muted-foreground">Loading stores…</p>}>
        <StoreTable />
      </Suspense>
    </div>
  );
}

async function StoreTable() {
  const admin = await requirePlatformAdmin();
  if (!inventorySource(admin)) return <InventoryNotConnected />;
  const stores = await listStores(admin);
  const root = getRootDomain();
  const monthly = stores.reduce((sum, store) => sum + storeMonthlyFee(store), 0);
  const storage = stores.reduce((sum, store) => sum + store.storage_used_bytes, 0);
  const pending = stores.reduce((sum, store) => sum + store.pendingUpgrades, 0);

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon={<Store className="size-4" aria-hidden />} label="Stores" value={String(stores.length)} />
        <Stat icon={<ArrowUpCircle className="size-4" aria-hidden />} label="Upgrade requests" value={String(pending)} />
        <Stat icon={<Wallet className="size-4" aria-hidden />} label="Monthly fees (draft prices)" value={formatPeso(monthly)} />
        <Stat icon={<HardDrive className="size-4" aria-hidden />} label="Storage used" value={formatGigabytes(storage)} />
      </div>

      <Card className="gap-0 py-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground uppercase">
              <tr>
                <th className="px-4 py-3 font-medium">Store</th>
                <th className="px-4 py-3 font-medium">Package</th>
                <th className="px-4 py-3 font-medium">Counters</th>
                <th className="px-4 py-3 font-medium">Branches</th>
                <th className="px-4 py-3 font-medium">Team</th>
                <th className="px-4 py-3 font-medium">Storage</th>
                <th className="px-4 py-3 font-medium">Logbooks</th>
                <th className="px-4 py-3 font-medium">Requests</th>
              </tr>
            </thead>
            <tbody>
              {stores.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-muted-foreground">
                    No stores yet.
                  </td>
                </tr>
              )}
              {stores.map((store) => {
                const storagePct = store.storage_limit_bytes ? Math.round((store.storage_used_bytes / store.storage_limit_bytes) * 100) : 0;
                return (
                  <tr key={store.id} className="border-b last:border-0 hover:bg-muted/30">
                    <td className="px-4 py-3">
                      <Link href={`/admin/inventory/${store.id}`} className="font-medium hover:underline">
                        {store.name}
                      </Link>
                      <a
                        href={storeUrl(store.slug, root)}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-1 text-xs text-muted-foreground hover:underline"
                      >
                        {store.slug} <ExternalLink className="size-3" aria-hidden />
                      </a>
                      <p className="text-xs text-muted-foreground">{INVENTORY_BUSINESS_NAMES[storeBusinessType(store)].name}</p>
                    </td>
                    <td className="px-4 py-3">
                      {inventoryPlanLabel(store.plan_tier)}
                      <p className="text-xs text-muted-foreground">{formatPeso(storeMonthlyFee(store))}/mo</p>
                    </td>
                    <td className="px-4 py-3 tabular-nums">{store.max_counters}</td>
                    <td className="px-4 py-3 tabular-nums">{formatBranchLimit(store.max_branches)}</td>
                    <td className="px-4 py-3 tabular-nums">{store.members}</td>
                    <td className="px-4 py-3 tabular-nums">
                      {formatGigabytes(store.storage_used_bytes)} / {formatGigabytes(store.storage_limit_bytes)}
                      <p className={cn("text-xs", storagePct >= 90 ? "text-destructive" : "text-muted-foreground")}>{storagePct}% used</p>
                    </td>
                    <td className="px-4 py-3">
                      {hasLogbookAccess(store) ? (store.has_logbook_export && store.plan_tier === "starter" ? "Add-on" : "Included") : "Off"}
                    </td>
                    <td className="px-4 py-3">
                      {store.pendingUpgrades ? <Badge>{store.pendingUpgrades} pending</Badge> : <span className="text-muted-foreground">None</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <Card className="gap-2 py-4">
      <CardHeader className="px-4">
        <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          {icon}
          {label}
        </CardTitle>
      </CardHeader>
      <CardContent className="px-4 text-2xl font-semibold tabular-nums">{value}</CardContent>
    </Card>
  );
}
