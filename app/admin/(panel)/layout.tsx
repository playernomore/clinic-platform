import { Suspense } from "react";
import Link from "next/link";
import { Boxes, Camera, FileText, Inbox, LayoutGrid, Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getPlatformAdmin, requirePlatformAdmin } from "@/lib/admin/auth";
import { countNewLeads } from "@/lib/admin/leads";
import { BRAND } from "@/lib/brand";

/**
 * VELTY Solutions control center: every VELTYCare clinic (this app's own
 * data), every VELTYStudio studio (read through its signed platform API,
 * lib/products/studio.ts) and, once it exists, VELTY Inventory. Staff sign in at /admin/login, never the clinic /login.
 */
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className="flex flex-1 flex-col bg-muted/30">
      <header className="border-b bg-background">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
          <Link href="/admin" className="flex items-center gap-2 font-bold">
            {BRAND.company} <Badge variant="secondary">Control center</Badge>
          </Link>
          <nav aria-label="Admin" className="flex flex-wrap gap-1">
            <Button asChild variant="ghost" size="sm">
              <Link href="/admin">
                <LayoutGrid aria-hidden /> Clinics
              </Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href="/admin/leads">
                <Inbox aria-hidden /> Leads
                <Suspense fallback={null}>
                  <NewLeadsBadge />
                </Suspense>
              </Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href="/admin/quotes">
                <FileText aria-hidden /> Quotes
              </Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href="/admin/clinics/new">
                <Plus aria-hidden /> New clinic
              </Link>
            </Button>
            <span aria-hidden className="mx-1 my-1.5 w-px bg-border" />
            <Button asChild variant="ghost" size="sm">
              <Link href="/admin/studios">
                <Camera aria-hidden /> Studios
              </Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href="/admin/inventory">
                <Boxes aria-hidden /> Inventory
                <Badge variant="outline" className="ml-0.5 h-5 px-1.5 text-[10px]">
                  Soon
                </Badge>
              </Link>
            </Button>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <form action="/auth/signout" method="post">
              <input type="hidden" name="to" value="admin" />
              <Button type="submit" variant="ghost" size="sm">
                Sign out
              </Button>
            </form>
          </div>
        </div>
      </header>
      <div className="mx-auto w-full max-w-7xl flex-1 px-4 pt-6 pb-32 sm:px-6 sm:pt-8">
        <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
          <AdminGate>{children}</AdminGate>
        </Suspense>
      </div>
    </div>
  );
}

async function AdminGate({ children }: { children: React.ReactNode }) {
  await requirePlatformAdmin();
  return children;
}

/** Number of leads still marked New, next to "Leads" in the nav. */
async function NewLeadsBadge() {
  const admin = await getPlatformAdmin();
  if (!admin) return null;
  const count = await countNewLeads(admin);
  return count ? <Badge className="ml-0.5 h-5 min-w-5 px-1.5 tabular-nums">{count}</Badge> : null;
}
