import { Suspense } from "react";
import type { Metadata } from "next";

import { AddonPriceForm, PlanPriceForm } from "@/components/admin/price-forms";
import { ProductIcon } from "@/components/admin/product-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { planTables } from "@/lib/admin/plan-limits";
import { ADDON_PRODUCT_LABEL, getPriceListWithMeta, type Price } from "@/lib/prices";
import { formatManilaDate } from "@/lib/format";

export const metadata: Metadata = { title: "Plans and prices · VELTY Solutions Control Panel" };

export default function AdminPlansPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Plans and prices</h1>
        <p className="mt-1 text-muted-foreground">
          One price list for every app. Change a price here and the Clinic app bills it from the next payment; the Photo
          Studio app, the Business app and veltysolutions.com/pricing show it within 5 minutes. Customers who hit a limit
          see an upgrade button; their request arrives in Support.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <Plans />
      </Suspense>
    </div>
  );
}

async function Plans() {
  const admin = await requirePlatformAdmin();
  const { prices, addons, source, updatedAt, updatedBy } = await getPriceListWithMeta();
  const readOnly = admin.mode === "demo" || source === "code" || source === "velty-admin";
  return (
    <>
      {source === "velty-admin" && (
        <p className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
          Prices are now set in VELTY Admin (Plans page) and shown here read-only. The Clinic app, the Photo Studio app,
          the Business app and veltysolutions.com all use that one price list.
        </p>
      )}
      {source === "code" && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Showing the rate card built into the apps. Run migration 028 on the Clinic database to edit prices here.
        </p>
      )}
      {updatedAt && (
        <p className="text-sm text-muted-foreground">
          Last change {formatManilaDate(updatedAt)}
          {updatedBy ? ` by ${updatedBy}` : ""}.
        </p>
      )}
      {planTables().map((table) => {
        const productPrices = prices[table.product as "care" | "studio" | "erp"] as Record<string, Price>;
        return (
          <Card key={table.product}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ProductIcon product={table.product} /> {table.appName}
              </CardTitle>
              <CardDescription>{table.enforced}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <PlanPriceForm
                product={table.product}
                readOnly={readOnly}
                rows={table.plans.map((plan) => ({ tier: plan.tier, name: plan.name, ...productPrices[plan.tier] }))}
              />
              <div>
                <p className="mb-2 text-sm font-medium">Add-ons</p>
                <AddonPriceForm product={table.product} readOnly={readOnly} rows={addons[table.product as "care" | "studio" | "erp"]} />
              </div>
              <div className="overflow-x-auto">
                <p className="mb-2 text-sm font-medium">What each plan includes</p>
                <table className="w-full min-w-[32rem] text-sm">
                  <thead>
                    <tr className="border-b text-left">
                      <th className="py-2 pr-4 font-medium text-muted-foreground">Limit</th>
                      {table.plans.map((plan) => (
                        <th key={plan.tier} className="py-2 pr-4 font-semibold">
                          {plan.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {table.rows.map((row) => (
                      <tr key={row.label} className="border-b last:border-0">
                        <td className="py-2 pr-4 text-muted-foreground">{row.label}</td>
                        {row.values.map((value, i) => (
                          <td key={i} className="py-2 pr-4 tabular-nums">
                            {value}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        );
      })}
      <Card>
        <CardHeader>
          <CardTitle>{ADDON_PRODUCT_LABEL.all}</CardTitle>
          <CardDescription>One-time services, offered with every app. Fill in “up to” to show a range.</CardDescription>
        </CardHeader>
        <CardContent>
          <AddonPriceForm product="all" readOnly={readOnly} rows={addons.all} />
        </CardContent>
      </Card>
    </>
  );
}
