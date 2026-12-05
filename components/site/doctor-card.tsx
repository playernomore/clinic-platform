import { Stethoscope } from "lucide-react";

import type { ClinicBranch, ClinicDoctor } from "@/lib/theme";
import { BookButton } from "./book-button";

function initials(name: string): string {
  return name
    .replace(/^(Dra?\.|Dr)\s+/i, "")
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
}

export function DoctorCard({
  doctor,
  branches,
  bookHref,
  featured = false,
}: {
  doctor: ClinicDoctor;
  branches: ClinicBranch[];
  bookHref?: string;
  featured?: boolean;
}) {
  const doctorBranches = branches.filter((branch) => doctor.branches.includes(branch.id));

  return (
    <article
      className={
        featured
          ? "flex flex-col gap-6 rounded-2xl border bg-card p-6 shadow-sm sm:flex-row sm:items-center sm:p-8"
          : "flex flex-col gap-4 rounded-xl border bg-card p-5 shadow-sm"
      }
    >
      <div
        aria-hidden
        className={`flex shrink-0 items-center justify-center rounded-full bg-[var(--clinic-accent)] font-bold text-[var(--clinic-primary)] ring-4 ring-[var(--clinic-accent)] ${featured ? "size-28 text-3xl" : "size-16 text-lg"}`}
      >
        {initials(doctor.name)}
      </div>
      <div className="flex flex-1 flex-col">
        <h3 className={featured ? "text-2xl font-bold" : "text-lg font-semibold"}>{doctor.name}</h3>
        {doctor.title && (
          <p className="flex items-center gap-1.5 text-sm font-medium text-[var(--clinic-primary)]">
            <Stethoscope className="size-4" aria-hidden /> {doctor.title}
          </p>
        )}
        {doctor.bio && <p className="mt-2 text-sm text-muted-foreground">{doctor.bio}</p>}
        {doctorBranches.length > 0 && (
          <p className="mt-3 text-xs text-muted-foreground">
            Clinic days at: {doctorBranches.map((branch) => branch.name).join(", ")}
          </p>
        )}
        {bookHref && (
          <div className="mt-4">
            <BookButton href={bookHref} label={`Book with ${doctor.name.split(" ")[0]} ${doctor.name.split(" ").at(-1)}`} size="sm" variant="outline" />
          </div>
        )}
      </div>
    </article>
  );
}
