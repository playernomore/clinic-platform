import type { Metadata } from "next";
import { Boxes } from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "Inventory · VELTY Solutions Control Panel" };

/**
 * VELTY Inventory has no app yet. When it ships, it exposes the same signed
 * /api/platform/v1 as VELTYStudio (velty-studio/lib/platform) and this page
 * lists its businesses like /admin/studios.
 */
export default function AdminInventoryPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Inventory</h1>
        <p className="mt-1 text-muted-foreground">Every business on VELTY Inventory will show here.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Boxes className="size-4" aria-hidden /> VELTY Inventory is coming soon
          </CardTitle>
          <CardDescription>No VELTY Inventory app is live yet, so there is nothing to manage here.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-muted-foreground">
          <p>When it launches, this page will show what Clinics and Studios show:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>every business with its package, seats, storage and status</li>
            <li>14-day free trials with days left, extend and mark paid</li>
            <li>suspend and reactivate, logged in VELTY Inventory&apos;s own audit log</li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
