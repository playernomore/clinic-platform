import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * Small, dependency-free charts for /app/reports. Single series each (the
 * title names it, so no legend), one neutral hue, thin rounded bars with a
 * 2px gap, recessive gridline, and a hover tooltip per bar (CSS only, also
 * reachable by keyboard focus). Every chart has a table view or lists its
 * numbers beside the bars.
 */

export function StatTile({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: string;
  hint?: string;
  icon?: ReactNode;
}) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
        {icon}
        {label}
      </p>
      <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export type ColumnDatum = { key: string; label: string; value: number; tooltip: string };

/** Vertical bars over a category axis (days, hours). */
export function ColumnChart({
  data,
  ariaLabel,
  height = 160,
  everyNthLabel = 1,
}: {
  data: ColumnDatum[];
  ariaLabel: string;
  height?: number;
  everyNthLabel?: number;
}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  if (!data.length) return <p className="py-8 text-center text-sm text-muted-foreground">No visits in this range.</p>;
  return (
    <figure aria-label={ariaLabel} className="w-full">
      <div className="relative flex items-end gap-[2px] border-b border-border/70" style={{ height }}>
        <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-border/50" aria-hidden />
        <span className="pointer-events-none absolute -top-2 right-0 bg-card pl-1 text-[10px] text-muted-foreground tabular-nums">
          {max}
        </span>
        {data.map((d) => (
          <div key={d.key} className="group relative flex h-full min-w-0 flex-1 items-end justify-center" tabIndex={0}>
            <div
              className="w-full max-w-6 rounded-t-[4px] bg-primary/80 transition-colors group-hover:bg-primary group-focus:bg-primary"
              style={{ height: `${d.value ? Math.max(2, (d.value / max) * 100) : 0}%` }}
            />
            <span
              role="tooltip"
              className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-md border bg-popover px-2 py-1 text-xs whitespace-nowrap text-popover-foreground shadow-sm group-hover:block group-focus:block"
            >
              {d.tooltip}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-[2px] text-[10px] text-muted-foreground" aria-hidden>
        {data.map((d, i) => (
          <span key={d.key} className="min-w-0 flex-1 truncate text-center">
            {i % everyNthLabel === 0 ? d.label : ""}
          </span>
        ))}
      </div>
    </figure>
  );
}

/** Horizontal bars with the name and value written beside each bar. */
export function BarList({
  rows,
  ariaLabel,
  detail,
}: {
  rows: { name: string; value: number; note?: string }[];
  ariaLabel: string;
  detail?: (row: { name: string; value: number; note?: string }) => string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="text-sm text-muted-foreground">Nothing to show for this range.</p>;
  return (
    <ul aria-label={ariaLabel} className="space-y-2.5">
      {rows.map((row) => (
        <li key={row.name} className="text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <span className="truncate">{row.name}</span>
            <span className="shrink-0 tabular-nums">
              <span className="font-medium">{row.value}</span>
              {row.note && <span className="ml-1.5 text-xs text-muted-foreground">{row.note}</span>}
            </span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-muted" title={detail?.(row)}>
            <div
              className={cn("h-2 rounded-full bg-primary/80")}
              style={{ width: `${row.value ? Math.max(2, (row.value / max) * 100) : 0}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
