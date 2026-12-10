import type { Metadata } from "next";
import { UtensilsCrossed } from "lucide-react";

import { ProductHeader } from "@/components/admin/product-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "VELTY Dine · VELTY Solutions Control Panel" };

/**
 * VELTY Dine (cafés and restaurants) has no app yet. When it ships it should
 * expose the same signed /api/platform/v1 as VELTYStudio (lib/platform/signature.ts)
 * and this page lists its restaurants like /admin/studios.
 */
export default function AdminDinePage() {
  return (
    <div className="space-y-6">
      <ProductHeader
        product="dine"
        active="list"
        description="Every café and restaurant on VELTY Dine will show here."
        status={{ label: "Coming soon", tone: "muted" }}
      />
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <UtensilsCrossed className="size-4" aria-hidden /> VELTY Dine is coming soon
          </CardTitle>
          <CardDescription>The VELTY Dine app is not live yet, so there is nothing to manage here.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-muted-foreground">
          <p>When it launches, this section will work like VELTYCare and VELTYStudio:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>every restaurant with its package, staff seats, branches and status</li>
            <li>14-day free trial, 7-day grace, extend and mark paid</li>
            <li>suspend and reactivate, with every action logged</li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
