import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";

import { InventoryNotConnected } from "@/components/admin/inventory-not-connected";
import { StoreBusinessTypeForm, StoreMemberToggle, StorePackageForm, UpgradeDecision } from "@/components/admin/inventory-controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { formatManilaDate } from "@/lib/format";
import { getStore, inventorySource } from "@/lib/inventory/data";
import {
  formatBranchLimit,
  INVENTORY_BUSINESS_NAMES,
  INVENTORY_PLANS,
  inventoryPlanLabel,
  isInventoryTier,
  storeBusinessType,
  storeMonthlyFee,
  storeUrl,
} from "@/lib/inventory/plans";
import { getRootDomain } from "@/lib/tenant";
import { formatGigabytes, formatPeso } from "@/lib/utils";

export const metadata: Metadata = { title: "Store · VELTY Inventory" };

const ROLE_NAMES = { owner: "Owner", pharmacist: "Pharmacist", cashier: "Cashier" } as const;
const REQUEST_NAMES = { growth: "Package B · Growth", multibranch: "Package C · Multi-Branch", logbook_addon: "Logbook export add-on" } as const;

export default function InventoryStorePage({ params }: PageProps<"/admin/inventory/[storeId]">) {
  return (
    <div className="space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href="/admin/inventory">
          <ArrowLeft aria-hidden /> All stores
        </Link>
      </Button>
      <Suspense fallback={<p className="text-muted-foreground">Loading store…</p>}>
        <StoreDetail params={params} />
      </Suspense>
    </div>
  );
}

async function StoreDetail({ params }: { params: Promise<{ storeId: string }> }) {
  const [{ storeId }, admin] = await Promise.all([params, requirePlatformAdmin()]);
  if (!inventorySource(admin)) return <InventoryNotConnected />;
  const detail = await getStore(admin, storeId);
  if (!detail) notFound();
  const { store, members, requests } = detail;
  const url = storeUrl(store.slug, getRootDomain());
  const tier = isInventoryTier(store.plan_tier) ? store.plan_tier : "starter";
  const pending = requests.filter((r) => r.status === "pending");
  const businessType = storeBusinessType(store);

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{store.name}</h1>
          <p className="mt-1 text-muted-foreground">
            {INVENTORY_BUSINESS_NAMES[businessType].name} · {inventoryPlanLabel(store.plan_tier)} · {formatPeso(storeMonthlyFee(store))}/mo (draft price)
            {store.address ? ` · ${store.address}` : ""}
          </p>
        </div>
        <Button asChild variant="outline">
          <a href={url} target="_blank" rel="noreferrer">
            {url.replace(/^https?:\/\//, "")} <ExternalLink aria-hidden />
          </a>
        </Button>
      </div>

      {pending.length > 0 && (
        <Card className="border-primary/40">
          <CardHeader>
            <CardTitle>Upgrade requests</CardTitle>
            <CardDescription>
              Filed from the store&apos;s upgrade screen. Check the QR Ph payment reference before approving; approving
              changes the store right away.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {pending.map((request) => (
              <div key={request.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm">
                <div>
                  <p className="font-medium">{REQUEST_NAMES[request.requested_tier]}</p>
                  <p className="text-muted-foreground">
                    Payment ref: {request.payment_reference ?? "none given"} · {formatManilaDate(request.created_at)}
                  </p>
                </div>
                <UpgradeDecision storeId={store.id} requestId={request.id} />
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Package &amp; limits</CardTitle>
            <CardDescription>Stores can&apos;t change these themselves.</CardDescription>
          </CardHeader>
          <CardContent>
            <StorePackageForm
              key={`${store.plan_tier}-${store.max_counters}-${store.max_branches}-${store.storage_limit_bytes}-${store.has_logbook_export}-${store.has_google_drive}`}
              storeId={store.id}
              tier={tier}
              maxCounters={store.max_counters}
              maxBranches={store.max_branches}
              storageLimitBytes={store.storage_limit_bytes}
              logbookAddon={store.has_logbook_export}
              googleDrive={store.has_google_drive}
              businessType={businessType}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Store</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <Row label="Storage">
              {formatGigabytes(store.storage_used_bytes)} of {formatGigabytes(store.storage_limit_bytes)}
            </Row>
            <Row label="Receipts issued">{Number(store.receipt_seq).toLocaleString("en-PH")}</Row>
            <Row label="TIN">{store.tin ?? "Not set"}</Row>
            {businessType === "pharmacy" && <Row label="FDA LTO">{store.fda_lto_number ?? "Not set"}</Row>}
            <Row label="Since">{formatManilaDate(store.created_at)}</Row>
            <Row label="Package defaults">
              {INVENTORY_PLANS[tier].maxCounters} counter(s), {formatBranchLimit(INVENTORY_PLANS[tier].maxBranches).toLowerCase()} branch(es)
            </Row>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Business type</CardTitle>
          <CardDescription>
            Sets the store app&apos;s wording and whether pharmacy-only screens show. Stores can&apos;t change this themselves.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <StoreBusinessTypeForm storeId={store.id} businessType={businessType} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Team</CardTitle>
          <CardDescription>The store&apos;s owner adds pharmacists and cashiers. Turning someone off blocks their sign-in.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {members.map((member) => (
            <div key={member.id} className="flex flex-wrap items-center justify-between gap-3 border-b pb-3 text-sm last:border-0 last:pb-0">
              <div>
                <p className="font-medium">
                  {member.full_name ?? member.email ?? "Unnamed"} <Badge variant="outline">{ROLE_NAMES[member.role]}</Badge>{" "}
                  {!member.is_active && <Badge variant="secondary">Off</Badge>}
                </p>
                <p className="text-muted-foreground">
                  {member.email ?? "No email"}
                  {member.prc_number ? ` · PRC ${member.prc_number}` : ""}
                </p>
              </div>
              <StoreMemberToggle storeId={store.id} memberId={member.id} active={member.is_active} />
            </div>
          ))}
          {members.length === 0 && <p className="text-sm text-muted-foreground">No one is on this store yet.</p>}
        </CardContent>
      </Card>

      {requests.some((r) => r.status !== "pending") && (
        <Card>
          <CardHeader>
            <CardTitle>Past requests</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {requests
              .filter((r) => r.status !== "pending")
              .map((r) => (
                <p key={r.id}>
                  {REQUEST_NAMES[r.requested_tier]} · {r.status === "approved" ? "Approved" : "Declined"} ·{" "}
                  <span className="text-muted-foreground">{formatManilaDate(r.created_at)}</span>
                </p>
              ))}
          </CardContent>
        </Card>
      )}
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right">{children}</span>
    </div>
  );
}
