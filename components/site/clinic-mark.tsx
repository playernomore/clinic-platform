import { cn } from "@/lib/utils";

/** The clinic logo, or an initials badge until a logo is uploaded in Settings > Website. */
export function ClinicMark({ name, logoUrl, className }: { name: string; logoUrl?: string | null; className?: string }) {
  if (logoUrl) {
    return (
      // Plain <img>: logos come from the clinic-public bucket or the demo image route.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={logoUrl} alt="" aria-hidden className={cn("size-9 shrink-0 rounded-lg object-contain", className)} />
    );
  }

  const initials = name
    .split(/\s+/)
    .filter((word) => /^[A-Z]/.test(word))
    .slice(0, 2)
    .map((word) => word[0])
    .join("");

  return (
    <span
      aria-hidden
      className={cn(
        "flex size-9 shrink-0 items-center justify-center rounded-lg bg-[var(--clinic-primary)] text-sm font-bold text-white",
        className,
      )}
    >
      {initials || "+"}
    </span>
  );
}
