import Link from "next/link";
import { Lock, Mail, MapPin, Phone } from "lucide-react";

import { BRAND_CREDIT, HUB_URL } from "@/lib/brand";
import type { SiteContext } from "@/lib/site";
import { displayHours } from "@/lib/theme";

export function SiteFooter({ site }: { site: SiteContext }) {
  const { clinic, theme } = site;

  return (
    <footer className="border-t bg-muted/40">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 text-sm sm:px-6 md:grid-cols-3">
        <div>
          <p className="font-semibold">{clinic.name}</p>
          {theme.specialty && <p className="text-muted-foreground">{theme.specialty}</p>}
          <ul className="mt-4 space-y-2 text-muted-foreground">
            {theme.address && (
              <li className="flex gap-2">
                <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden /> {theme.address}
              </li>
            )}
            {theme.phone && (
              <li className="flex gap-2">
                <Phone className="mt-0.5 size-4 shrink-0" aria-hidden />
                <a href={`tel:${theme.phone.replace(/[^\d+]/g, "")}`} className="hover:underline">
                  {theme.phone}
                </a>
              </li>
            )}
            {theme.email && (
              <li className="flex gap-2">
                <Mail className="mt-0.5 size-4 shrink-0" aria-hidden />
                <a href={`mailto:${theme.email}`} className="hover:underline">
                  {theme.email}
                </a>
              </li>
            )}
          </ul>
        </div>

        <div>
          <p className="font-semibold">Clinic hours</p>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-muted-foreground">
            {displayHours(theme).map((row) => (
              <div key={row.days} className="contents">
                <dt className="font-medium text-foreground">{row.days}</dt>
                <dd>{row.time}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div>
          <p className="flex items-center gap-2 font-semibold">
            <Lock className="size-4" aria-hidden /> Your privacy
          </p>
          <p className="mt-2 text-muted-foreground">
            We collect only what we need to schedule your visit, and keep it confidential under the Data Privacy
            Act of 2012 (RA 10173).
          </p>
          <Link href={site.href("book")} className="mt-3 inline-block font-medium text-[var(--clinic-primary)] hover:underline">
            Book an appointment
          </Link>
        </div>
      </div>
      <div className="border-t">
        <p className="mx-auto max-w-6xl px-4 py-4 text-xs text-muted-foreground sm:px-6">
          © {clinic.name} ·{" "}
          <a href={HUB_URL} target="_blank" rel="noopener" className="hover:underline">
            {BRAND_CREDIT}
          </a>
        </p>
      </div>
    </footer>
  );
}
