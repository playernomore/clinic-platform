import { manilaNow } from "@/lib/booking/slots";

/** Date range for /app/reports, in Manila calendar days (YYYY-MM-DD, inclusive). */

export const RANGE_PRESETS = [
  { id: "today", label: "Today" },
  { id: "7d", label: "Last 7 days" },
  { id: "30d", label: "Last 30 days" },
  { id: "month", label: "This month" },
  { id: "last-month", label: "Last month" },
] as const;

export type RangePreset = (typeof RANGE_PRESETS)[number]["id"] | "custom";
export type ReportRange = { preset: RangePreset; from: string; to: string; branch: string | null };

const MAX_DAYS = 366;

function shift(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function presetRange(preset: Exclude<RangePreset, "custom">, now: Date): { from: string; to: string } {
  const today = manilaNow(now).date;
  switch (preset) {
    case "today":
      return { from: today, to: today };
    case "7d":
      return { from: shift(today, -6), to: today };
    case "month":
      return { from: `${today.slice(0, 8)}01`, to: today };
    case "last-month": {
      const firstThis = `${today.slice(0, 8)}01`;
      const lastPrev = shift(firstThis, -1);
      return { from: `${lastPrev.slice(0, 8)}01`, to: lastPrev };
    }
    default:
      return { from: shift(today, -29), to: today };
  }
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function parseRange(
  params: Record<string, string | string[] | undefined>,
  now: Date,
  branches: string[],
): ReportRange {
  const branchParam = first(params.branch);
  const branch = branchParam && branches.includes(branchParam) ? branchParam : null;
  const presetParam = first(params.range);
  const from = first(params.from);
  const to = first(params.to);
  // Custom dates apply when chosen, or when only from/to are given (CSV links).
  const wantsCustom = presetParam === "custom" || (!presetParam && !!from && !!to);
  if (wantsCustom && from && to && DATE.test(from) && DATE.test(to) && !Number.isNaN(Date.parse(from)) && !Number.isNaN(Date.parse(to))) {
    const [a, b] = from <= to ? [from, to] : [to, from];
    const capped = daysBetween(a, b) > MAX_DAYS ? shift(b, -MAX_DAYS) : a;
    return { preset: "custom", from: capped, to: b, branch };
  }
  const preset = (RANGE_PRESETS.find((p) => p.id === presetParam)?.id ?? "30d") as Exclude<RangePreset, "custom">;
  return { preset, ...presetRange(preset, now), branch };
}

export function eachDay(from: string, to: string): string[] {
  const days: string[] = [];
  for (let d = from; d <= to && days.length <= MAX_DAYS; d = shift(d, 1)) days.push(d);
  return days;
}
