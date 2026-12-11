import { cn } from "@/lib/utils";

/**
 * Small stacked bar chart for Control Panel analytics (server-rendered, no
 * chart library). One column per period, one segment per series, in fixed
 * series order and colour. Hover a column for its numbers (native tooltip);
 * the page shows the same numbers as a table for screen readers and print.
 */

export type BarSeries = { key: string; name: string; color: string };
export type BarColumn = { label: string; values: Record<string, number> };

export function StackedBars({
  series,
  columns,
  format = (n) => n.toLocaleString("en-PH"),
  label,
}: {
  series: BarSeries[];
  columns: BarColumn[];
  format?: (n: number) => string;
  /** What the chart shows, for screen readers. */
  label: string;
}) {
  const totals = columns.map((c) => series.reduce((sum, s) => sum + (c.values[s.key] ?? 0), 0));
  const max = Math.max(...totals, 0);
  const lastIndex = columns.length - 1;
  return (
    <figure className="space-y-3" aria-label={label}>
      {series.length > 1 && (
        <figcaption className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {series.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5">
              <span aria-hidden className="size-2.5 rounded-sm" style={{ background: s.color }} />
              {s.name}
            </span>
          ))}
        </figcaption>
      )}
      <div className="relative">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-border" />
        <span aria-hidden className="absolute -top-2 right-0 bg-card pl-1 text-[10px] text-muted-foreground tabular-nums">
          {format(max)}
        </span>
        <div className="flex h-40 items-end gap-1 border-b border-border pt-3 sm:gap-2" role="img" aria-label={label}>
          {columns.map((column, i) => {
            const total = totals[i];
            const tip = [
              `${column.label}: ${format(total)}`,
              ...(series.length > 1 ? series.map((s) => `${s.name}: ${format(column.values[s.key] ?? 0)}`) : []),
            ].join("\n");
            return (
              <div key={column.label} title={tip} className="group relative flex h-full flex-1 flex-col justify-end">
                {i === lastIndex && total > 0 && (
                  <span className="mb-0.5 text-center text-[10px] font-medium text-foreground tabular-nums">{format(total)}</span>
                )}
                <div
                  className="flex flex-col-reverse gap-[2px] overflow-hidden rounded-t-[4px] transition-opacity group-hover:opacity-80"
                  style={{ height: max ? `${(total / max) * 100}%` : 0 }}
                >
                  {series.map((s) => {
                    const v = column.values[s.key] ?? 0;
                    if (!v) return null;
                    return <div key={s.key} style={{ background: s.color, flexGrow: v, flexBasis: 0, minHeight: 2 }} />;
                  })}
                </div>
              </div>
            );
          })}
        </div>
        <div aria-hidden className="mt-1 flex gap-1 sm:gap-2">
          {columns.map((column, i) => (
            <span
              key={column.label}
              className={cn(
                "flex-1 truncate text-center text-[10px] text-muted-foreground",
                // Every other label on small screens so they never collide.
                i % 2 === 1 && i !== lastIndex && "invisible sm:visible",
              )}
            >
              {column.label}
            </span>
          ))}
        </div>
      </div>
    </figure>
  );
}
