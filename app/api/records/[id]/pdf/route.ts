import { NextResponse } from "next/server";

import { isClinician } from "@/lib/consult/notes";
import { renderNotePdf } from "@/lib/export/pdf";
import { isUuid } from "@/lib/records/rules";
import { logAudit } from "@/lib/staff/audit";
import { getStaffContext } from "@/lib/staff/context";
import { getPatientChart, getRecord } from "@/lib/staff/data";
import { currentTime } from "@/lib/time";

/** GET /api/records/:id/pdf — printable prescription, certificate or consult note. */
export async function GET(_request: Request, { params }: RouteContext<"/api/records/[id]/pdf">) {
  const { id } = await params;
  const ctx = await getStaffContext();
  if (!ctx) return new NextResponse("Sign in first.", { status: 401 });
  if (!isUuid(id) || !isClinician(ctx.role)) return new NextResponse("Not found", { status: 404 });

  const now = currentTime();
  const record = await getRecord(ctx, id, now);
  if (!record?.clinical_notes) return new NextResponse("Not found", { status: 404 });
  const chart = await getPatientChart(ctx, record.patient_id, now);
  if (!chart) return new NextResponse("Not found", { status: 404 });

  const doctor = chart.appointments.find((appt) => appt.id === record.appointment_id)?.requested_doctor ?? null;
  const bytes = await renderNotePdf({
    clinic: { name: ctx.clinic.name, address: ctx.theme.address, phone: ctx.theme.phone, email: ctx.theme.email },
    patient: chart.patient,
    record,
    doctor,
    now,
  });
  await logAudit(ctx, "medical_record.printed", "medical_records", record.id, {}, now);

  return new NextResponse(new Blob([bytes as BlobPart], { type: "application/pdf" }), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${record.record_type}-${record.created_at.slice(0, 10)}.pdf"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
