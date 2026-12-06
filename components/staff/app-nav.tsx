"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CloudUpload, Globe, LayoutDashboard, ListOrdered, ShieldCheck, UserCog, Users } from "lucide-react";

import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/app", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { href: "/app/queue", label: "Queue", icon: ListOrdered, exact: false },
  { href: "/app/patients", label: "Patients", icon: Users, exact: false },
];

const OWNER_LINKS = [
  { href: "/app/settings/site", label: "Website", icon: Globe, exact: false },
  { href: "/app/settings/staff", label: "Staff", icon: UserCog, exact: false },
  { href: "/app/audit", label: "Audit log", icon: ShieldCheck, exact: false },
  { href: "/app/settings/backup", label: "Backup", icon: CloudUpload, exact: false },
];

/** owner: adds website and staff settings, the audit log and Drive backup. */
export function AppNav({ owner = false }: { owner?: boolean }) {
  return <NavLinks pathname={usePathname()} owner={owner} />;
}

/** Same links without the active state, while the pathname streams in. */
export function AppNavFallback() {
  return <NavLinks pathname={null} owner={false} />;
}

function NavLinks({ pathname, owner }: { pathname: string | null; owner: boolean }) {
  return (
    <nav aria-label="Clinic app" className="flex gap-1 overflow-x-auto">
      {(owner ? [...LINKS, ...OWNER_LINKS] : LINKS).map(({ href, label, icon: Icon, exact }) => {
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
