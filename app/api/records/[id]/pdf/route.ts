import { NextResponse } from "next/server";

import { isClinician } from "@/lib/consult/notes";
import { recordFilename, renderRecordDocument } from "@/lib/export/record-document";
import { isUuid } from "@/lib/records/rules";
import { listDoctorProfiles } from "@/lib/settings/documents";
import { logAudit } from "@/lib/staff/audit";
import { getStaffContext } from "@/lib/staff/context";
import { getPatientChart, getRecord } from "@/lib/staff/data";
import { currentTime } from "@/lib/time";

/** GET /api/records/:id/pdf — e-Rx, lab request, medical certificate or consult note on the letterhead. */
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

  // The author's credentials; the visit's requested doctor as a fallback name.
  const author = (await listDoctorProfiles(ctx)).find((profile) => profile.userId === record.uploaded_by) ?? null;
  const requested = chart.appointments.find((appt) => appt.id === record.appointment_id)?.requested_doctor ?? null;
  const bytes = await renderRecordDocument(ctx, { record, patient: chart.patient, author, requestedDoctor: requested, now });
  await logAudit(
    ctx,
    "medical_record.printed",
    "medical_records",
    record.id,
    { record_type: record.record_type, patient_id: record.patient_id },
    now,
  );

  return new NextResponse(new Blob([bytes as BlobPart], { type: "application/pdf" }), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${recordFilename(record)}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
