"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, CloudUpload, FileSignature, Globe, LayoutDashboard, ListOrdered, Lock, PackagePlus, Pill, Receipt, Wallet, ShieldCheck, UserCog, Users } from "lucide-react";

import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/app", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { href: "/app/queue", label: "Queue", icon: ListOrdered, exact: false },
  { href: "/app/patients", label: "Patients", icon: Users, exact: false },
  { href: "/app/billing", label: "Billing", icon: Receipt, exact: false },
];

/** Owners and doctors (reports include fee totals). */
const CLINICIAN_LINKS = [
  { href: "/app/reports", label: "Reports", icon: BarChart3, exact: false },
  { href: "/app/settings/documents", label: "Rx & certs", icon: FileSignature, exact: false },
];

const OWNER_LINKS = [
  { href: "/app/settings/site", label: "Website", icon: Globe, exact: false },
  { href: "/app/settings/staff", label: "Staff", icon: UserCog, exact: false },
  { href: "/app/audit", label: "Audit log", icon: ShieldCheck, exact: false },
  { href: "/app/settings/privacy", label: "Privacy", icon: Lock, exact: false },
  { href: "/app/settings/backup", label: "Backup", icon: CloudUpload, exact: false },
  { href: "/app/settings/addons", label: "Add-ons", icon: PackagePlus, exact: false },
  { href: "/app/subscription", label: "Subscription", icon: Wallet, exact: false },
];

/** owner: adds website and staff settings, the audit log and Drive backup. */
export function AppNav({
  owner = false,
  clinician = false,
  dispensary = false,
}: {
  owner?: boolean;
  clinician?: boolean;
  /** 018: the In-Clinic Dispensary add-on is active. */
  dispensary?: boolean;
}) {
  return <NavLinks pathname={usePathname()} owner={owner} clinician={clinician} dispensary={dispensary} />;
}

/** Same links without the active state, while the pathname streams in. */
export function AppNavFallback() {
  return <NavLinks pathname={null} owner={false} clinician={false} dispensary={false} />;
}

function NavLinks({
  pathname,
  owner,
  clinician,
  dispensary,
}: {
  pathname: string | null;
  owner: boolean;
  clinician: boolean;
  dispensary: boolean;
}) {
  const links = [
    ...LINKS,
    ...(dispensary ? [{ href: "/app/dispensary", label: "Dispensary", icon: Pill, exact: false }] : []),
    ...(clinician ? CLINICIAN_LINKS : []), ...(owner ? OWNER_LINKS : [])];
  return (
    <nav aria-label="Clinic app" className="flex gap-1 overflow-x-auto">
      {links.map(({ href, label, icon: Icon, exact }) => {
        const active = !!pathname && (exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`));
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap text-muted-foreground hover:bg-accent hover:text-foreground",
              active && "bg-accent text-foreground",
            )}
          >
            <Icon className="size-4" aria-hidden />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
