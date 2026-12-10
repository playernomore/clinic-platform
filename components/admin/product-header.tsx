import Link from "next/link";
import { BedDouble, Boxes, Building2, Camera, Factory, Hourglass, List, Plus, UtensilsCrossed } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PRODUCTS, type ProductKey } from "@/lib/admin/products";
import { cn } from "@/lib/utils";

const ICONS: Record<ProductKey, typeof Building2> = {
  care: Building2,
  studio: Camera,
  erp: Factory,
  inventory: Boxes,
  dine: UtensilsCrossed,
  hotel: BedDouble,
};

export function ProductIcon({ product, className }: { product: ProductKey; className?: string }) {
  const Icon = ICONS[product];
  return <Icon className={className} aria-hidden />;
}

/**
 * The same header on every product section: name, what it is, its status,
 * and the same tabs (customers, free trials, add new).
 */
export function ProductHeader({
  product,
  active,
  description,
  status,
}: {
  product: ProductKey;
  active: "list" | "trials";
  description: string;
  /** e.g. "Connected", "Not connected", "Coming soon". */
  status?: { label: string; tone: "ok" | "warn" | "muted" };
}) {
  const info = PRODUCTS[product];
  const tabs: { href?: string; label: string; icon: React.ReactNode; on: boolean }[] = [
    { href: info.launched || info.comingSoon ? info.href : undefined, label: info.customers, icon: <List aria-hidden />, on: active === "list" },
    {
      href: info.hasTrials ? `/admin/trials?product=${product}` : undefined,
      label: "Free trials",
      icon: <Hourglass aria-hidden />,
      on: active === "trials",
    },
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-lg border bg-background">
            <ProductIcon product={product} className="size-5" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{info.name}</h1>
              {status && (
                <Badge
                  variant="outline"
                  className={cn(
                    status.tone === "ok" && "border-emerald-300 bg-emerald-50 text-emerald-900",
                    status.tone === "warn" && "border-amber-300 bg-amber-50 text-amber-900",
                  )}
                >
                  {status.label}
                </Badge>
              )}
            </div>
            <p className="mt-1 text-muted-foreground">{description}</p>
          </div>
        </div>
        {info.newHref && !info.disabled && (
          <Button asChild>
            <Link href={info.newHref}>
              <Plus aria-hidden /> New {info.customer}
            </Link>
          </Button>
        )}
      </div>
      <nav aria-label={`${info.name} sections`} className="flex flex-wrap gap-1 border-b">
        {tabs.map((tab) =>
          tab.href ? (
            <Link
              key={tab.label}
              href={tab.href}
              aria-current={tab.on ? "page" : undefined}
              className={cn(
                "-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium [&_svg]:size-4",
                tab.on ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.icon} {tab.label}
            </Link>
          ) : (
            <span
              key={tab.label}
              className="-mb-px flex cursor-default items-center gap-1.5 border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground/60 [&_svg]:size-4"
              title="Not available yet"
            >
              {tab.icon} {tab.label}
            </span>
          ),
        )}
      </nav>
    </div>
  );
}
