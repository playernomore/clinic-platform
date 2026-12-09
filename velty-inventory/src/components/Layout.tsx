import { Boxes, FileBarChart, LogOut, ShoppingCart } from "lucide-react";
import type { ReactNode } from "react";

import { getApi } from "../lib/api";
import { Link, usePathname } from "../lib/router";
import { useSession } from "../lib/session";

const NAV = [
  { href: "/pos", label: "POS", icon: ShoppingCart },
  { href: "/inventory", label: "Inventory", icon: Boxes },
  { href: "/reports", label: "Reports", icon: FileBarChart },
];

export function Layout({ children, onSignOut }: { children: ReactNode; onSignOut: () => void }) {
  const path = usePathname();
  const { store, member } = useSession();
  const api = getApi();
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="no-print sticky top-0 z-40 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">VELTY Inventory</p>
            <p className="truncate text-sm font-medium text-slate-900">{store.name}</p>
          </div>
          <nav className="flex gap-1">
            {NAV.map(({ href, label, icon: Icon }) => (
              <Link key={href} href={href}
                className={`flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium ${path.startsWith(href) ? "bg-teal-50 text-teal-800" : "text-slate-600 hover:bg-slate-100"}`}>
                <Icon className="size-4" /> {label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            {api.demo && <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">Demo data</span>}
            <span className="hidden text-slate-600 sm:inline">{member.full_name} · <span className="capitalize">{member.role}</span></span>
            <button type="button" onClick={onSignOut} className="rounded p-1.5 text-slate-500 hover:bg-slate-100" title={api.demo ? "Reset demo" : "Sign out"} aria-label="Sign out">
              <LogOut className="size-4" />
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-5">{children}</main>
    </div>
  );
}
