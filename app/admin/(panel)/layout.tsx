import { Suspense } from "react";
import Link from "next/link";
import { Activity, Boxes, Building2, Camera, FileText, Hourglass, Inbox, LayoutDashboard } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getPlatformAdmin, requirePlatformAdmin } from "@/lib/admin/auth";
import { countNewLeads } from "@/lib/admin/leads";
import { BRAND } from "@/lib/brand";

/**
 * VELTY Solutions Control Panel (controlpanel.veltysolutions.com): every VELTYCare clinic (this app's own
 * data), every VELTYStudio studio (read through its signed platform API,
 * lib/products/studio.ts) and every VELTY Inventory store
 * (its own Supabase project, lib/inventory/). Staff sign in at /admin/login, never the clinic /login.
 */
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className="flex flex-1 flex-col bg-muted/30">
      <header className="border-b bg-background">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
          <Link href="/admin" className="flex items-center gap-2 font-bold">
            {BRAND.company} <Badge variant="secondary">Control Panel</Badge>
          </Link>
          <nav aria-label="Control panel" className="flex flex-wrap gap-1">
            <NavLink href="/admin" icon={<LayoutDashboard aria-hidden />} label="Overview" />
            <NavLink href="/admin/clinics" icon={<Building2 aria-hidden />} label="Clinics" />
            <NavLink href="/admin/studios" icon={<Camera aria-hidden />} label="Studios" />
            <NavLink href="/admin/inventory" icon={<Boxes aria-hidden />} label="Inventory" />
            <span aria-hidden className="mx-1 my-1.5 w-px bg-border" />
            <NavLink href="/admin/trials" icon={<Hourglass aria-hidden />} label="Trials" />
            <Button asChild variant="ghost" size="sm">
              <Link href="/admin/leads">
                <Inbox aria-hidden /> Leads
                <Suspense fallback={null}>
                  <NewLeadsBadge />
                </Suspense>
              </Link>
            </Button>
            <NavLink href="/admin/quotes" icon={<FileText aria-hidden />} label="Quotes" />
            <NavLink href="/admin/health" icon={<Activity aria-hidden />} label="Health" />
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

function NavLink({ href, icon, label }: { href: string; icon: React.ReactNode; label: string }) {
  return (
    <Button asChild variant="ghost" size="sm">
      <Link href={href}>
        {icon} {label}
      </Link>
    </Button>
  );
}
