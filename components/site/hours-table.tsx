import { Clock } from "lucide-react";

export function HoursTable({ rows, title = "Clinic hours" }: { rows: { days: string; time: string }[]; title?: string }) {
  return (
    <div className="rounded-xl border bg-card p-5 shadow-sm">
      <h3 className="flex items-center gap-2 font-semibold">
        <Clock className="size-5 text-[var(--clinic-primary)]" aria-hidden /> {title}
      </h3>
      {rows.length ? (
        <dl className="mt-3 divide-y text-sm">
          {rows.map((row) => (
            <div key={row.days} className="flex justify-between gap-4 py-2">
              <dt className="font-medium">{row.days}</dt>
              <dd className="text-right text-muted-foreground">{row.time}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">Please call the clinic for hours.</p>
      )}
      <p className="mt-2 text-xs text-muted-foreground">Closed on regular holidays.</p>
    </div>
  );
}
