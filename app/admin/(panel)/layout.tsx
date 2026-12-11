import { Suspense } from "react";
import Link from "next/link";
import { Activity, FileText, Gauge, Hourglass, Inbox, LayoutDashboard, LifeBuoy, MonitorPlay, TrendingUp, Wallet } from "lucide-react";

import { ProductIcon } from "@/components/admin/product-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getPlatformAdmin, requirePlatformAdmin } from "@/lib/admin/auth";
import { countNewLeads } from "@/lib/admin/leads";
import { PRODUCTS, PRODUCT_ORDER } from "@/lib/admin/products";
import { BRAND } from "@/lib/brand";
import { countOpenTickets } from "@/lib/support/store";

/**
 * VELTY Solutions Control Panel (controlpanel.veltysolutions.com): every VELTYCare clinic (this app's own
 * data), every VELTYStudio studio (read through its signed platform API,
 * lib/products/studio.ts). VELTY Inventory (its own Supabase project, lib/inventory/)
 * is disabled and hidden, like VELTY ERP, VELTY Dine and VELTY Hotel. Staff sign in at /admin/login, never the clinic /login.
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
            <NavLink href="/admin/growth" icon={<TrendingUp aria-hidden />} label="Growth" />
            {PRODUCT_ORDER.map((key) => (
              <NavLink
                key={key}
                href={PRODUCTS[key].href}
                icon={<ProductIcon product={key} />}
                label={PRODUCTS[key].name}
              />
            ))}
            <span aria-hidden className="mx-1 my-1.5 w-px bg-border" />
            <NavLink href="/admin/trials" icon={<Hourglass aria-hidden />} label="Free trials" />
            <Button asChild variant="ghost" size="sm">
              <Link href="/admin/leads">
                <Inbox aria-hidden /> Leads
                <Suspense fallback={null}>
                  <NewLeadsBadge />
                </Suspense>
              </Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href="/admin/support">
                <LifeBuoy aria-hidden /> Support
                <Suspense fallback={null}>
                  <OpenTicketsBadge />
                </Suspense>
              </Link>
            </Button>
            <NavLink href="/admin/billing" icon={<Wallet aria-hidden />} label="Billing" />
            <NavLink href="/admin/plans" icon={<Gauge aria-hidden />} label="Plans" />
            <NavLink href="/admin/quotes" icon={<FileText aria-hidden />} label="Quotes" />
            <NavLink href="/admin/demos" icon={<MonitorPlay aria-hidden />} label="Demos" />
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

/** Tickets waiting for a VELTY reply, next to "Support" in the nav. */
async function OpenTicketsBadge() {
  const admin = await getPlatformAdmin();
  if (!admin) return null;
  const count = await countOpenTickets(admin.mode).catch(() => 0);
  return count ? <Badge className="ml-0.5 h-5 min-w-5 bg-amber-600 px-1.5 tabular-nums">{count}</Badge> : null;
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
