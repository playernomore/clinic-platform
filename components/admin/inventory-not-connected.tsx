import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/** Shown when the control panel has no keys for the VELTY Inventory Supabase project. */
export function InventoryNotConnected() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Connect VELTY Inventory</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm text-muted-foreground">
        <p>
          VELTY Inventory runs on its own Supabase project. To manage its stores here, add two secrets to this
          Worker (Cloudflare dashboard, or <code>wrangler secret put … --env production</code>):
        </p>
        <ul className="list-disc pl-5">
          <li>
            <code>INVENTORY_SUPABASE_URL</code>: the Inventory project&apos;s URL
          </li>
          <li>
            <code>INVENTORY_SUPABASE_SERVICE_ROLE_KEY</code>: its service_role key (Project Settings → API)
          </li>
        </ul>
      </CardContent>
    </Card>
  );
}
