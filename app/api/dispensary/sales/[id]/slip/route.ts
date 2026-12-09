import { NextResponse } from "next/server";

import { getSale, getSalePatient, hasDispensary } from "@/lib/dispensary/data";
import { renderChargeSlip } from "@/lib/export/charge-slip";
import { isUuid } from "@/lib/records/rules";
import { letterheadContact } from "@/lib/settings/documents";
import { logAudit } from "@/lib/staff/audit";
import { getStaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";

/** GET /api/dispensary/sales/:id/slip — the privacy-safe charge slip PDF. */
export async function GET(_request: Request, { params }: RouteContext<"/api/dispensary/sales/[id]/slip">) {
  const { id } = await params;
  const ctx = await getStaffContext();
  if (!ctx) return new NextResponse("Sign in first.", { status: 401 });
  if (!isUuid(id) || !hasDispensary(ctx)) return new NextResponse("Not found", { status: 404 });
  const now = currentTime();
  const sale = await getSale(ctx, id, now);
  if (!sale) return new NextResponse("Not found", { status: 404 });
  const patient = await getSalePatient(ctx, sale.patient_id, now);
  const contact = letterheadContact(ctx);
  const bytes = await renderChargeSlip({
    clinic: { name: ctx.clinic.name, address: contact.address, phone: contact.phone },
    sale,
    patient,
    now,
  });
  await logAudit(ctx, "dispensary.slip_printed", "dispensary_sales", sale.id, { sale_number: sale.sale_number ?? null }, now);
  return new NextResponse(new Blob([bytes as BlobPart], { type: "application/pdf" }), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="charge-slip-${sale.sale_number ?? "x"}.pdf"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
