import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function Section({
  id,
  eyebrow,
  title,
  description,
  action,
  tinted = false,
  children,
}: {
  id?: string;
  eyebrow?: string;
  title: string;
  description?: string | null;
  action?: ReactNode;
  tinted?: boolean;
  children: ReactNode;
}) {
  return (
    <section id={id} className={cn("scroll-mt-20", tinted && "bg-[var(--clinic-accent)]")}>
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            {eyebrow && (
              <p className="text-sm font-semibold tracking-wide text-[var(--clinic-primary)] uppercase">{eyebrow}</p>
            )}
            <h2 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">{title}</h2>
            {description && <p className="mt-2 text-muted-foreground">{description}</p>}
          </div>
          {action}
        </div>
        {children}
      </div>
    </section>
  );
}

/** Pages other than Home start with a compact title band. */
export function PageHeading({ title, description }: { title: string; description?: string | null }) {
  return (
    <div className="bg-[var(--clinic-accent)]">
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
        <h1 className="text-3xl font-bold tracking-tight text-[var(--clinic-primary)] sm:text-4xl">{title}</h1>
        {description && <p className="mt-2 max-w-2xl text-muted-foreground">{description}</p>}
      </div>
    </div>
  );
}
