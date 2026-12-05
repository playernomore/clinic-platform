import Link from "next/link";
import { ChevronRight, MapPin, Phone } from "lucide-react";

import type { ClinicBranch, ClinicDoctor } from "@/lib/theme";
import { BookButton } from "./book-button";

export function BranchCard({
  branch,
  hours,
  doctors,
  detailHref,
  bookHref,
}: {
  branch: ClinicBranch;
  hours: { days: string; time: string }[];
  doctors: ClinicDoctor[];
  detailHref?: string;
  bookHref: string;
}) {
  return (
    <article className="flex flex-col rounded-xl border bg-card p-5 shadow-sm">
      <h3 className="text-lg font-semibold">{branch.name}</h3>
      <p className="mt-1 flex gap-2 text-sm text-muted-foreground">
        <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden /> {branch.address}
      </p>
      {branch.phone && (
        <p className="mt-1 flex gap-2 text-sm text-muted-foreground">
          <Phone className="mt-0.5 size-4 shrink-0" aria-hidden />
          <a href={`tel:${branch.phone.replace(/[^\d+]/g, "")}`} className="hover:underline">
            {branch.phone}
          </a>
        </p>
      )}
      <dl className="mt-3 space-y-0.5 text-sm">
        {hours.map((row) => (
          <div key={row.days} className="flex gap-2">
            <dt className="font-medium">{row.days}</dt>
            <dd className="text-muted-foreground">{row.time}</dd>
          </div>
        ))}
      </dl>
      {doctors.length > 0 && (
        <p className="mt-3 text-xs text-muted-foreground">
          {doctors.length} {doctors.length === 1 ? "doctor" : "doctors"}: {doctors.map((d) => d.title || d.name).join(", ")}
        </p>
      )}
      <div className="mt-auto flex flex-wrap items-center gap-3 pt-4">
        <BookButton href={bookHref} label="Book here" size="sm" />
        {detailHref && (
          <Link href={detailHref} className="inline-flex items-center text-sm font-medium text-[var(--clinic-primary)] hover:underline">
            Branch details <ChevronRight className="size-4" aria-hidden />
          </Link>
        )}
      </div>
    </article>
  );
}

/** Opens the address in Google Maps (a link, so no third-party embed loads on the page). */
export function mapsHref(query: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}
