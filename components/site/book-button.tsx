import Link from "next/link";
import { CalendarCheck } from "lucide-react";

import { cn } from "@/lib/utils";

/** Primary call to action, in the clinic's brand colour. */
export function BookButton({
  href,
  label = "Book an appointment",
  size = "lg",
  variant = "solid",
  className,
}: {
  href: string;
  label?: string;
  size?: "sm" | "lg";
  variant?: "solid" | "outline";
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-md font-semibold transition-colors focus-visible:ring-[3px] focus-visible:ring-[var(--clinic-primary)]/40 focus-visible:outline-none",
        size === "lg" ? "h-11 px-6 text-base" : "h-9 px-3 text-sm",
        variant === "solid"
          ? "bg-[var(--clinic-primary)] text-white shadow-sm hover:bg-[var(--clinic-primary)]/90"
          : "border border-[var(--clinic-primary)] text-[var(--clinic-primary)] hover:bg-[var(--clinic-accent)]",
        className,
      )}
    >
      <CalendarCheck className={size === "lg" ? "size-5" : "size-4"} aria-hidden />
      {label}
    </Link>
  );
}
