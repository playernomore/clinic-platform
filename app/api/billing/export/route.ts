import { NextResponse, type NextRequest } from "next/server";

import { billsCsv, manilaBounds } from "@/lib/billing/csv";
import { hasBillingAddon, listBills } from "@/lib/billing/data";
import { parseBillFilter } from "@/lib/billing/types";
import { parseRange } from "@/lib/reports/range";
import { logAudit } from "@/lib/staff/audit";
import { getStaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";

/**
 * GET /api/billing/export?from=&to=&filter=&hmo= — billing log CSV. It has
 * patient names and Senior/PWD IDs (BIR sales book, HMO claims), so owners
 * only, and every download is audited.
 */
export async function GET(request: NextRequest) {
  const ctx = await getStaffContext();
  if (!ctx || ctx.role !== "owner" || !hasBillingAddon(ctx)) return new NextResponse("Not found", { status: 404 });
  const now = currentTime();
  const params = Object.fromEntries(request.nextUrl.searchParams);
  const range = parseRange(params, now, []);
  const filter = parseBillFilter(params.filter);
  const hmo = params.hmo && params.hmo.length <= 80 ? params.hmo : null;
  const bills = await listBills(ctx, manilaBounds(range.from, range.to), filter, hmo, now);

  await logAudit(ctx, "billing.exported", "clinics", ctx.clinic.id, { from: range.from, to: range.to, filter, rows: bills.length }, now);
  const csv = billsCsv([...bills].reverse(), { clinic: ctx.clinic.name, from: range.from, to: range.to });
  return new NextResponse("﻿" + csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="billing-${range.from}-to-${range.to}.csv"`,
      "cache-control": "private, no-store",
    },
  });
}
