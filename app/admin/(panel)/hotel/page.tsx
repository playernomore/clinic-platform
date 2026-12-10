import type { Metadata } from "next";
import { BedDouble } from "lucide-react";

import { ProductHeader } from "@/components/admin/product-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "VELTY Hotel · VELTY Solutions Control Panel" };

/**
 * VELTY Hotel (hotels, resorts and inns) has no app yet. When it ships it should
 * expose the same signed /api/platform/v1 as VELTYStudio (lib/platform/signature.ts)
 * and this page lists its hotels like /admin/studios.
 */
export default function AdminHotelPage() {
  return (
    <div className="space-y-6">
      <ProductHeader
        product="hotel"
        active="list"
        description="Every hotel, resort and inn on VELTY Hotel will show here."
        status={{ label: "Coming soon", tone: "muted" }}
      />
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <BedDouble className="size-4" aria-hidden /> VELTY Hotel is coming soon
          </CardTitle>
          <CardDescription>The VELTY Hotel app is not live yet, so there is nothing to manage here.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-muted-foreground">
          <p>When it launches, this section will work like VELTYCare and VELTYStudio:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>every property with its package, rooms, staff seats and status</li>
            <li>14-day free trial, 7-day grace, extend and mark paid</li>
            <li>suspend and reactivate, with every action logged</li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
