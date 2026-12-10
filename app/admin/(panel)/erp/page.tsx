import type { Metadata } from "next";
import { Layers } from "lucide-react";

import { ProductHeader } from "@/components/admin/product-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "VELTY ERP · VELTY Solutions Control Panel" };

/**
 * VELTY ERP will replace VELTY Inventory (Jefferson, 2026-12-11). Hidden from
 * the nav until ready (PRODUCTS.erp.shown). It has no app yet. When it ships it should expose the same signed /api/platform/v1 as
 * VELTYStudio (lib/platform/signature.ts) and this page lists its companies
 * like /admin/studios.
 */
export default function AdminErpPage() {
  return (
    <div className="space-y-6">
      <ProductHeader
        product="erp"
        active="list"
        description="Every company on VELTY ERP will show here."
        status={{ label: "Coming soon", tone: "muted" }}
      />
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Layers className="size-4" aria-hidden /> VELTY ERP is coming soon
          </CardTitle>
          <CardDescription>
            VELTY ERP replaces VELTY Inventory. Its app is not live yet, so there is nothing to manage here.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-muted-foreground">
          <p>When it launches, this section will work like VELTYCare and VELTYStudio:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>every company with its package, users, branches and status</li>
            <li>14-day free trial, 7-day grace, extend and mark paid</li>
            <li>suspend and reactivate, with every action logged</li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
