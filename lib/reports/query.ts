import "server-only";

import { ADDONS } from "@/lib/plans";
import type { StaffContext } from "@/lib/staff/context";
import { createClient } from "@/lib/supabase/server";
import { demoReport } from "./demo";
import { parseReport, type ClinicReport } from "./types";

/** Reports: paid add-on on any package (ADDONS.reports.includedIn lists packages that include it). Owners and doctors only. */
export function hasReportsAddon(ctx: StaffContext): boolean {
  return ADDONS.reports.includedIn.includes(ctx.clinic.plan_tier) || ctx.clinic.reports_addon_enabled;
}

export function canViewReports(ctx: StaffContext): boolean {
  return ctx.role === "owner" || ctx.role === "doctor";
}

export type ReportResult = { ok: true; report: ClinicReport } | { ok: false; reason: string };

export async function getClinicReport(
  ctx: StaffContext,
  range: { from: string; to: string; branch: string | null },
  now: Date,
): Promise<ReportResult> {
  if (!canViewReports(ctx)) return { ok: false, reason: "forbidden" };
  if (!hasReportsAddon(ctx)) return { ok: false, reason: "addon_required" };
  if (ctx.mode === "demo") return { ok: true, report: demoReport(ctx.clinic.id, ctx.theme, range, now) };

  const supabase = await createClient();
  if (!supabase) return { ok: false, reason: "unavailable" };
  const { data, error } = await supabase.rpc("clinic_report", {
    p_clinic_id: ctx.clinic.id,
    p_from: range.from,
    p_to: range.to,
    p_branch: range.branch,
  });
  if (error) {
    const reason = /^[a-z_]+$/.test(error.message) ? error.message : "unavailable";
    if (reason === "unavailable") console.error("clinic_report failed:", error.message);
    return { ok: false, reason };
  }
  return { ok: true, report: parseReport(data) };
}

/** CSV of the summary: aggregates only, never patient names. */
export function reportCsv(report: ClinicReport, meta: { clinic: string; from: string; to: string; branch: string | null }): string {
  const esc = (v: string | number | null) => {
    const s = v === null ? "" : String(v);
    return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"` : s;
  };
  const rows: (string | number | null)[][] = [
    ["Clinic", meta.clinic],
    ["From", meta.from],
    ["To", meta.to],
    ["Branch", meta.branch ?? "All"],
    [],
    ["Metric", "Value"],
    ...Object.entries(report.totals).map(([k, v]) => [k, v] as (string | number)[]),
    ["avg_wait_min", report.wait.avg_wait_min],
    ["max_wait_min", report.wait.max_wait_min],
    ["avg_consult_min", report.wait.avg_consult_min],
    [],
    ["Date", "Visits", "Completed", "No-show"],
    ...report.by_day.map((d) => [d.date, d.visits, d.completed, d.no_show]),
    [],
    ["Doctor", "Visits", "Completed", "No-show"],
    ...report.by_doctor.map((d) => [d.name, d.visits, d.completed ?? null, d.no_show ?? null]),
    [],
    ["Branch", "Visits", "Completed", "No-show", "Fees (PHP)"],
    ...report.by_branch.map((d) => [d.name, d.visits, d.completed ?? null, d.no_show ?? null, d.fee_total ?? null]),
    [],
    ["Payment", "Visits"],
    ...report.by_payment.map((d) => [d.name, d.visits]),
    [],
    ["Message", "Channel", "Status", "Count"],
    ...report.messages.map((m) => [m.kind, m.channel, m.status, m.count]),
  ];
  return rows.map((row) => row.map(esc).join(",")).join("\r\n") + "\r\n";
}
