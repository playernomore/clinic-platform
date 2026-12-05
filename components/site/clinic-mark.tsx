import { cn } from "@/lib/utils";

/** Initials badge used as the clinic logo until a logo is uploaded to clinic-public. */
export function ClinicMark({ name, className }: { name: string; className?: string }) {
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
