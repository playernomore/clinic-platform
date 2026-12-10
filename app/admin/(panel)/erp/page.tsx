import type { Metadata } from "next";
import Link from "next/link";

import { ProductHeader } from "@/components/admin/product-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "VELTY ERP · VELTY Solutions Control Panel" };

/**
 * VELTY ERP: a new product that replaces VELTY Inventory (Jefferson,
 * 2026-12-10). Not built yet, so this page only marks its place in the panel
 * (the panel layout already checks that a VELTY staff member is signed in).
 */
export default function ErpPage() {
  return (
    <div className="space-y-6">
      <ProductHeader
        product="erp"
        active="list"
        description="VELTY ERP replaces VELTY Inventory. Its companies will be managed here once it launches."
        status={{ label: "Coming soon", tone: "muted" }}
      />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Not launched yet</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-muted-foreground">
          <p>VELTY ERP is being planned as a new product. No companies can be added yet.</p>
          <p>
            VELTY Inventory is disabled and hidden from the panel. Its stores and data are kept, and its{" "}
            <Link href="/admin/inventory" className="font-medium text-foreground underline">
              store list
            </Link>{" "}
            still opens from here.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
