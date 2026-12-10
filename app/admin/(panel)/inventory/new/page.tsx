import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { NewStoreForm } from "@/components/admin/inventory-controls";
import { InventoryNotConnected } from "@/components/admin/inventory-not-connected";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { INVENTORY_ENABLED } from "@/lib/admin/products";
import { inventorySource } from "@/lib/inventory/data";
import { getRootDomain } from "@/lib/tenant";

export const metadata: Metadata = { title: "New store · VELTY Inventory" };

export default function NewStorePage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href="/admin/inventory">
          <ArrowLeft aria-hidden /> All stores
        </Link>
      </Button>
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">New VELTY Inventory store</h1>
        <p className="mt-1 text-muted-foreground">
          Sets up the pharmacy or retail store, its package limits and the owner&apos;s sign-in at its own web address.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <Form />
      </Suspense>
    </div>
  );
}

async function Form() {
  const admin = await requirePlatformAdmin();
  if (!INVENTORY_ENABLED) {
    return (
      <p className="rounded-md border px-3 py-2 text-sm text-muted-foreground">
        VELTY Inventory is disabled and replaced by VELTY ERP, so no new stores can be added.
      </p>
    );
  }
  if (!inventorySource(admin)) return <InventoryNotConnected />;
  return (
    <Card>
      <CardContent>
        <NewStoreForm rootDomain={getRootDomain()} />
      </CardContent>
    </Card>
  );
}
