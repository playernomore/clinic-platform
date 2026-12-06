import { NextResponse, type NextRequest } from "next/server";

import { getClinicReport, reportCsv } from "@/lib/reports/query";
import { parseRange } from "@/lib/reports/range";
import { logAudit } from "@/lib/staff/audit";
import { getStaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";

/** GET /api/reports/export?from=&to=&branch= — summary CSV (aggregates only), owners and doctors with Reports. */
export async function GET(request: NextRequest) {
  const ctx = await getStaffContext();
  if (!ctx) return new NextResponse("Not found", { status: 404 });
  const now = currentTime();
  const range = parseRange(
    Object.fromEntries(request.nextUrl.searchParams),
    now,
    ctx.theme.branches.map((b) => b.name),
  );
  const result = await getClinicReport(ctx, range, now);
  if (!result.ok) return new NextResponse("Not found", { status: 404 });

  await logAudit(ctx, "reports.exported", "clinics", ctx.clinic.id, { from: range.from, to: range.to, branch: range.branch }, now);
  const csv = reportCsv(result.report, { clinic: ctx.clinic.name, from: range.from, to: range.to, branch: range.branch });
  return new NextResponse("﻿" + csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="report-${range.from}-to-${range.to}.csv"`,
      "cache-control": "private, no-store",
    },
  });
}
