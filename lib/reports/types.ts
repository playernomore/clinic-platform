/** Shape of clinic_report() (008) and of the demo report. Counts only, never patient names. */

export type Breakdown = { name: string; visits: number; completed?: number; no_show?: number; fee_total?: number };

export type ClinicReport = {
  totals: {
    visits: number;
    completed: number;
    no_show: number;
    cancelled: number;
    open: number;
    online: number;
    walk_in: number;
    unique_patients: number;
    new_patients: number;
    senior_pwd: number;
    fee_total: number;
    fee_visits: number;
  };
  wait: { avg_wait_min: number | null; max_wait_min: number | null; avg_consult_min: number | null };
  by_day: { date: string; visits: number; completed: number; no_show: number }[];
  by_hour: { hour: number; visits: number }[];
  by_doctor: Breakdown[];
  by_branch: Breakdown[];
  by_payment: Breakdown[];
  messages: { kind: "confirmation" | "reminder"; channel: "sms" | "email"; status: string; count: number }[];
};

function num(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function numOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function list<T>(value: unknown, map: (row: Record<string, unknown>) => T): T[] {
  return Array.isArray(value) ? value.filter((row) => row && typeof row === "object").map((row) => map(row as Record<string, unknown>)) : [];
}

function breakdown(row: Record<string, unknown>): Breakdown {
  return {
    name: String(row.name ?? ""),
    visits: num(row.visits),
    completed: row.completed === undefined ? undefined : num(row.completed),
    no_show: row.no_show === undefined ? undefined : num(row.no_show),
    fee_total: row.fee_total === undefined ? undefined : num(row.fee_total),
  };
}

/** Defensive parse of the RPC's JSON (numbers may arrive as strings). */
export function parseReport(raw: unknown): ClinicReport {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const t = (r.totals ?? {}) as Record<string, unknown>;
  const w = (r.wait ?? {}) as Record<string, unknown>;
  return {
    totals: {
      visits: num(t.visits),
      completed: num(t.completed),
      no_show: num(t.no_show),
      cancelled: num(t.cancelled),
      open: num(t.open),
      online: num(t.online),
      walk_in: num(t.walk_in),
      unique_patients: num(t.unique_patients),
      new_patients: num(t.new_patients),
      senior_pwd: num(t.senior_pwd),
      fee_total: num(t.fee_total),
      fee_visits: num(t.fee_visits),
    },
    wait: {
      avg_wait_min: numOrNull(w.avg_wait_min),
      max_wait_min: numOrNull(w.max_wait_min),
      avg_consult_min: numOrNull(w.avg_consult_min),
    },
    by_day: list(r.by_day, (row) => ({
      date: String(row.date ?? ""),
      visits: num(row.visits),
      completed: num(row.completed),
      no_show: num(row.no_show),
    })),
    by_hour: list(r.by_hour, (row) => ({ hour: num(row.hour), visits: num(row.visits) })),
    by_doctor: list(r.by_doctor, breakdown),
    by_branch: list(r.by_branch, breakdown),
    by_payment: list(r.by_payment, breakdown),
    messages: list(r.messages, (row) => ({
      kind: row.kind === "reminder" ? "reminder" : "confirmation",
      channel: row.channel === "sms" ? "sms" : "email",
      status: String(row.status ?? ""),
      count: num(row.count),
    })),
  };
}
