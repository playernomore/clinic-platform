"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CloudUpload, CreditCard, FileSignature, Globe, Lock, PackagePlus, ShieldCheck, UserCog, UserRound } from "lucide-react";

import { cn } from "@/lib/utils";

export type SettingsRole = "owner" | "clinician" | "staff";

/**
 * 032: one Settings area. Owners see every page; doctors and front desk see their own
 * profile, Rx & certs (doctors) and the add-on list.
 */
const PAGES = [
  { href: "/app/settings/site", label: "Website", icon: Globe, roles: ["owner"] },
  { href: "/app/settings/staff", label: "Staff", icon: UserCog, roles: ["owner"] },
  { href: "/app/settings/profile", label: "My profile", icon: UserRound, roles: ["owner", "clinician", "staff"] },
  { href: "/app/settings/documents", label: "Rx & certs", icon: FileSignature, roles: ["owner", "clinician"] },
  { href: "/app/settings/audit", label: "Audit log", icon: ShieldCheck, roles: ["owner"] },
  { href: "/app/settings/privacy", label: "Privacy", icon: Lock, roles: ["owner"] },
  { href: "/app/settings/backup", label: "Backup", icon: CloudUpload, roles: ["owner"] },
  { href: "/app/settings/payments", label: "Online payments", icon: CreditCard, roles: ["owner"] },
  { href: "/app/settings/addons", label: "Add-ons", icon: PackagePlus, roles: ["owner", "clinician", "staff"] },
] as const;

export function SettingsNav({ role }: { role: SettingsRole | null }) {
  const pathname = usePathname();
  const pages = PAGES.filter((page) => role && (page.roles as readonly string[]).includes(role));
  if (!pages.length) return null;
  return (
    <nav aria-label="Settings" className="mb-6 flex gap-1 overflow-x-auto border-b pb-2">
      {pages.map(({ href, label, icon: Icon }) => {
        const active = pathname === href || pathname.startsWith(`${href}/`);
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
