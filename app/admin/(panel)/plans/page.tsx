import { Suspense } from "react";
import type { Metadata } from "next";

import { ProductIcon } from "@/components/admin/product-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { planTables } from "@/lib/admin/plan-limits";
import { formatPeso } from "@/lib/utils";

export const metadata: Metadata = { title: "Plans · VELTY Solutions Control Panel" };

export default function AdminPlansPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Plans and limits</h1>
        <p className="mt-1 text-muted-foreground">
          What each plan includes in every app, as on veltysolutions.com/pricing. Customers who hit a limit see an upgrade
          button; their request arrives in Support.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <Plans />
      </Suspense>
    </div>
  );
}

async function Plans() {
  await requirePlatformAdmin();
  return planTables().map((table) => (
    <Card key={table.product}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ProductIcon product={table.product} /> {table.appName}
        </CardTitle>
        <CardDescription>{table.enforced}</CardDescription>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full min-w-[32rem] text-sm">
          <thead>
            <tr className="border-b text-left">
              <th className="py-2 pr-4 font-medium text-muted-foreground">Limit</th>
              {table.plans.map((plan) => (
                <th key={plan.name} className="py-2 pr-4 font-semibold">
                  {plan.name}
                  <span className="block text-xs font-normal text-muted-foreground">{formatPeso(plan.monthlyPhp)}/mo</span>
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
      </CardContent>
    </Card>
  ));
}
