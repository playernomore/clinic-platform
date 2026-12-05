import { HeartPulse } from "lucide-react";

import type { ClinicService } from "@/lib/theme";

export function ServiceList({ services }: { services: ClinicService[] }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {services.map((service) => (
        <li key={service.name} className="rounded-xl border bg-card p-5 shadow-sm">
          <HeartPulse className="size-6 text-[var(--clinic-primary)]" aria-hidden />
          <h3 className="mt-3 font-semibold">{service.name}</h3>
          {service.description && <p className="mt-1 text-sm text-muted-foreground">{service.description}</p>}
        </li>
      ))}
    </ul>
  );
}
