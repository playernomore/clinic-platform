import Link from "next/link";
import { Menu } from "lucide-react";

import type { SiteContext } from "@/lib/site";
import { PAGE_LABELS, navPages } from "@/lib/site-pages";
import { BookButton } from "./book-button";
import { ClinicMark } from "./clinic-mark";

/** Sticky header. The Book button stays visible on phones, where most bookings happen. */
export function SiteHeader({ site, videoOn = false }: { site: SiteContext; /** 035: the clinic takes video consults. */ videoOn?: boolean }) {
  const pages = navPages(site.clinic.plan_tier);
  const onePage = pages.length === 1;
  // Package A is a one-page site: the nav jumps to sections instead of pages.
  const links = onePage
    ? [
        { href: `${site.href("home")}#doctor`, label: "Doctor" },
        { href: `${site.href("home")}#services`, label: "Services" },
        { href: `${site.href("home")}#hours`, label: "Hours" },
        { href: `${site.href("home")}#location`, label: "Location" },
      ]
    : pages.map((page) => ({ href: site.href(page), label: PAGE_LABELS[page] }));
  if (videoOn) links.push({ href: site.href("online"), label: "Online consult" });

  return (
    <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 sm:px-6">
        <Link href={site.href("home")} className="flex min-w-0 items-center gap-2">
          <ClinicMark name={site.clinic.name} logoUrl={site.theme.logoUrl} />
          <span className="truncate font-semibold">{site.clinic.name}</span>
        </Link>

        <nav aria-label="Main" className="ml-auto hidden items-center gap-1 md:flex">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="rounded-md px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-[var(--clinic-accent)] hover:text-[var(--clinic-primary)]"
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <BookButton href={site.href("book")} label="Book" size="sm" className="ml-auto shrink-0 md:ml-2" />

        <details className="group relative md:hidden">
          <summary
            className="flex size-9 cursor-pointer list-none items-center justify-center rounded-md border [&::-webkit-details-marker]:hidden"
            aria-label="Open menu"
          >
            <Menu className="size-5" aria-hidden />
          </summary>
          <nav
            aria-label="Mobile"
            className="absolute right-0 mt-2 w-56 rounded-lg border bg-background p-2 shadow-lg"
          >
            {links.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="block rounded-md px-3 py-2 text-sm font-medium hover:bg-[var(--clinic-accent)]"
              >
                {link.label}
              </Link>
            ))}
          </nav>
        </details>
      </div>
    </header>
  );
}
