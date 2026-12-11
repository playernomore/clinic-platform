import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Building, Hourglass, Wallet } from "lucide-react";

import { ProductHeader } from "@/components/admin/product-header";
import { AccessBadge, ErpNotConnected } from "@/components/admin/erp";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { isErpConnected } from "@/lib/erp/client";
import { ERP_APP_URL, ERP_PLANS, erpMonthlyFee, listErpBusinesses, type ErpBusiness } from "@/lib/erp/data";
import { formatManilaDate } from "@/lib/format";
import { formatPeso } from "@/lib/utils";

export const metadata: Metadata = { title: "VELTY ERP · VELTY Solutions Control Panel" };

/**
 * VELTY ERP, sold as the Business Management App (repo playernomore/velty-ims).
 * Reads its own Supabase project with the service-role key (lib/erp).
 */
export default function AdminErpPage() {
  return (
    <div className="space-y-6">
      <ProductHeader
        product="erp"
        active="list"
        description="Every business on the Business Management App: plan, trial or paid period, owner, users and activity."
        status={isErpConnected() ? { label: "Connected", tone: "ok" } : { label: "Not connected", tone: "warn" }}
      />
      <Suspense fallback={<p className="text-muted-foreground">Loading businesses…</p>}>
        <BusinessTable />
      </Suspense>
    </div>
  );
}

function periodText(b: ErpBusiness): string {
  if (b.legacy) return "Not billed";
  if (b.access === "trial" || (b.access === "grace" && !b.paidUntil)) return b.trialEndsAt ? `Trial ends ${formatManilaDate(b.trialEndsAt)}` : "Trial";
  if (b.paidUntil) return `Paid until ${formatManilaDate(b.paidUntil)}`;
  return b.access === "active" ? "No end date" : "—";
}

async function BusinessTable() {
  const admin = await requirePlatformAdmin();
  const result = await listErpBusinesses(admin);
  if (!result.ok) return <ErpNotConnected message={result.message} />;
  const rows = result.data;
  const monthly = rows.reduce((sum, b) => sum + erpMonthlyFee(b), 0);
  const trials = rows.filter((b) => b.access === "trial" || b.access === "grace").length;

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat icon={<Building className="size-4" aria-hidden />} label="Businesses" value={String(rows.length)} />
        <Stat icon={<Hourglass className="size-4" aria-hidden />} label="On trial or grace" value={String(trials)} />
        <Stat icon={<Wallet className="size-4" aria-hidden />} label="Monthly fees (paying)" value={formatPeso(monthly)} />
      </div>
      {rows.length === 0 ? (
        <Card>
          <CardContent className="text-sm text-muted-foreground">
            No businesses yet. They appear here when someone starts a free trial at <a className="underline" href={`${ERP_APP_URL}/#/signup`}>{ERP_APP_URL.replace("https://", "")}/#/signup</a>.
          </CardContent>
        </Card>
      ) : (
        <Card className="gap-0 py-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground uppercase">
                <tr>
                  <th className="px-4 py-3 font-medium">Business</th>
                  <th className="px-4 py-3 font-medium">Plan</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Period</th>
                  <th className="px-4 py-3 font-medium">Users</th>
                  <th className="px-4 py-3 font-medium">Items · Orders</th>
                  <th className="px-4 py-3 font-medium">Started</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((b) => (
                  <tr key={b.id} className="hover:bg-muted/30">
                    <td className="px-4 py-3">
                      <Link href={`/admin/erp/${b.id}`} className="font-medium underline-offset-4 hover:underline">{b.name}</Link>
                      <div className="text-xs text-muted-foreground">{b.ownerEmail ?? "no owner"}</div>
                    </td>
                    <td className="px-4 py-3">{ERP_PLANS[b.plan]?.name ?? b.plan}</td>
                    <td className="px-4 py-3"><AccessBadge business={b} /></td>
                    <td className="px-4 py-3 text-muted-foreground">{periodText(b)}</td>
                    <td className="px-4 py-3">{b.members} / {ERP_PLANS[b.plan]?.users ?? "—"}</td>
                    <td className="px-4 py-3">{b.items} · {b.orders}</td>
                    <td className="px-4 py-3 text-muted-foreground">{formatManilaDate(b.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <Card className="gap-2">
      <CardHeader className="flex flex-row items-center gap-2 text-sm text-muted-foreground">{icon}{label}</CardHeader>
      <CardContent className="text-2xl font-semibold">{value}</CardContent>
    </Card>
  );
}
