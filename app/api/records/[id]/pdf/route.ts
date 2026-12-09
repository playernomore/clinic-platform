import { NextResponse } from "next/server";

import { clinicPublicUrl } from "@/lib/booking/manage-rules";
import { isClinician } from "@/lib/consult/notes";
import { renderNotePdf } from "@/lib/export/pdf";
import { isUuid } from "@/lib/records/rules";
import { letterheadContact, listDoctorProfiles, readBrandingImage } from "@/lib/settings/documents";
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
  const author = (await listDoctorProfiles(ctx)).find((profile) => profile.userId === record.uploaded_by);
  const requested = chart.appointments.find((appt) => appt.id === record.appointment_id)?.requested_doctor ?? null;
  const contact = letterheadContact(ctx);
  const [logo, signature] = await Promise.all([
    readBrandingImage(ctx, contact.logoPath),
    readBrandingImage(ctx, author?.signaturePath),
  ]);

  const bytes = await renderNotePdf({
    clinic: { name: ctx.clinic.name, address: contact.address, phone: contact.phone, email: contact.email, logo },
    patient: chart.patient,
    record,
    doctor: {
      name: author?.displayName ?? requested,
      specialty: author?.specialty,
      prcNumber: author?.prcNumber,
      ptrNumber: author?.ptrNumber,
      s2Number: author?.s2Number,
      signature,
    },
    verifyUrl: record.cert_code
      ? clinicPublicUrl({ slug: ctx.clinic.slug, custom_domain: null }, `/verify/${record.cert_code}`)
      : null,
    now,
  });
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
      "content-disposition": `inline; filename="${record.record_type}-${record.created_at.slice(0, 10)}.pdf"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
