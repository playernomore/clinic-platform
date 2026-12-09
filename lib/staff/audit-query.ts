import { auditFilterPrefix } from "./audit-labels";

/** Manila YYYY-MM-DD for an instant. */
export function manilaDate(date: Date): string {
  return new Date(date.getTime() + 8 * 3600000).toISOString().slice(0, 10);
}

function validDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
}

/** Without the Privacy & Audit Log add-on, the log shows the last 7 days. */
export const FREE_AUDIT_DAYS = 7;

/**
 * Reads ?from=&to=&group=&page=&patient= with safe defaults (last 7 days, at
 * most 1 year). `full` = the RA 10173 Privacy & Audit Log add-on: any range
 * in the last year and the patient search; otherwise the last 7 days only.
 */
export function parseAuditQuery(
  params: Record<string, string | string[] | undefined>,
  now: Date,
  pageSize = 50,
  full = true,
) {
  const today = manilaDate(now);
  let to = validDate(params.to) && params.to <= today ? params.to : today;
  let from = validDate(params.from) ? params.from : manilaDate(new Date(now.getTime() - 6 * 86400000));
  if (from > to) [from, to] = [to, from];
  const yearBefore = manilaDate(new Date(Date.parse(to) - 365 * 86400000));
  if (from < yearBefore) from = yearBefore;
  if (!full) {
    const floor = manilaDate(new Date(now.getTime() - (FREE_AUDIT_DAYS - 1) * 86400000));
    if (from < floor) from = floor;
    if (to < floor) to = floor;
  }
  const patient = full && typeof params.patient === "string" ? params.patient.trim().slice(0, 80) : "";
  const group = typeof params.group === "string" ? params.group : "";
  const page = Math.min(Math.max(Number.parseInt(String(params.page ?? "1"), 10) || 1, 1), 500);
  return { from, to, group, prefix: auditFilterPrefix(group), page, pageSize, patient };
}
