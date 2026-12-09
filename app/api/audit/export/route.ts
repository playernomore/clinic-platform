import { NextResponse, type NextRequest } from "next/server";

import { auditLabel, toCsv } from "@/lib/staff/audit-labels";
import { listAudit, logAudit } from "@/lib/staff/audit";
import { parseAuditQuery } from "@/lib/staff/audit-query";
import { getStaffContext } from "@/lib/staff/context";
import { searchPatients } from "@/lib/staff/data";
import { currentTime } from "@/lib/time";

/** GET /api/audit/export?from=&to=&group= — owner-only CSV of the audit trail. */
export async function GET(request: NextRequest) {
  const ctx = await getStaffContext();
  // CSV downloads come with the RA 10173 Privacy & Audit Log add-on.
  if (!ctx || ctx.role !== "owner" || !ctx.clinic.has_audit_logs) return new NextResponse("Not found", { status: 404 });
  const now = currentTime();
  const query = parseAuditQuery(Object.fromEntries(request.nextUrl.searchParams), now, 1000);
  const patientIds = query.patient
    ? (await searchPatients(ctx, query.patient, now)).slice(0, 20).map((patient) => patient.id)
    : null;

  const rows: unknown[][] = [["time_utc", "staff", "action", "description", "target_table", "target_id", "details"]];
  for (let page = 1; page <= 20; page += 1) {
    const { entries, hasMore } = await listAudit(ctx, { ...query, page, patientIds }, now);
    for (const entry of entries) {
      rows.push([entry.at, entry.actor, entry.action, auditLabel(entry.action), entry.table, entry.targetId, entry.details]);
    }
    if (!hasMore) break;
  }
  await logAudit(ctx, "audit.exported", "audit_logs", null, { from: query.from, to: query.to, rows: rows.length - 1 }, now);

  return new NextResponse("﻿" + toCsv(rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="audit-log-${query.from}-to-${query.to}.csv"`,
      "cache-control": "private, no-store",
    },
  });
}
