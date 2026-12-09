import "server-only";

import type { ClinicRow, Json, MedicalRecordRow, PatientRow } from "@/types/database";
import { anonClient } from "@/lib/booking/store";
import { demoBills } from "@/lib/demo/billing-store";
import { demoClinicById, demoMembers } from "@/lib/demo/clinic-registry";
import { demoCheckPortalCode } from "@/lib/demo/portal-store";
import { demoLogAudit, demoPatient, demoRecordById, demoSetPaymentProof } from "@/lib/demo/staff-store";
import { recordFilename, renderRecordDocument, type DocumentAuthor } from "@/lib/export/record-document";
import { isSafeImage, sniffImage } from "@/lib/settings/image-check";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseThemeConfig } from "@/lib/theme";
import {
  PAYMENT_PROOF_MAX_BYTES,
  PORTAL_CODE_PATTERN,
  PORTAL_HISTORY_DAYS,
  isPortalDocumentType,
  paymentProofPath,
  type PortalFailure,
  type PortalResult,
  type PortalView,
  type PortalVisit,
} from "./rules";

/**
 * Patient portal (016). With Supabase, every call goes through the anon
 * SECURITY DEFINER RPCs that check the code, the last 4 mobile digits, the
 * lockout and the payment hold. Only after they pass does the server use the
 * service role to render a document or store a proof of payment.
 */

export const PAYMENT_PROOF_BUCKET = "payment-proofs";

type RpcJson = Record<string, Json | undefined>;

function asRow(data: unknown): RpcJson | null {
  return data && typeof data === "object" && !Array.isArray(data) ? (data as RpcJson) : null;
}

function failure(row: RpcJson | null): PortalFailure {
  const error = typeof row?.error === "string" ? row.error : "unknown";
  if (error === "wrong_digits") return { ok: false, error, attemptsLeft: Number(row?.attempts_left ?? 0) };
  if (error === "locked" || error === "not_found" || error === "unpaid" || error === "not_allowed") return { ok: false, error };
  return { ok: false, error: "unknown" };
}

function str(value: Json | undefined): string | null {
  return typeof value === "string" ? value : null;
}

// ---------- demo ----------

function demoMobile(clinicId: string, patientId: string, now: Date): string | null {
  return demoPatient(clinicId, patientId, now)?.patient.mobile_number ?? null;
}

function demoVerify(code: string, last4: string, now: Date) {
  return demoCheckPortalCode(code, last4, (clinicId, patientId) => demoMobile(clinicId, patientId, now), now);
}

function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter((part) => part && !/^[\p{P}]+$/u.test(part))
    .map((part) => `${part[0].toUpperCase()}.`)
    .join(" ");
}

function demoView(clinicId: string, patientId: string, now: Date): PortalView | null {
  const chart = demoPatient(clinicId, patientId, now);
  if (!chart) return null;
  const since = now.getTime() - PORTAL_HISTORY_DAYS * 86_400_000;
  const bills = demoBills(clinicId, now);
  const visits: PortalVisit[] = chart.appointments
    .filter((appt) => new Date(appt.scheduled_at).getTime() > since)
    .slice(0, 30)
    .map((appt) => {
      const teleconsult = appt.consult_type === "teleconsult";
      const locked = !!appt.release_docs_on_payment && !appt.is_paid;
      const bill = bills.find((b) => b.appointment_id === appt.id && !b.voided_at);
      return {
        id: appt.id,
        scheduledAt: appt.scheduled_at,
        branch: appt.branch_name,
        doctor: appt.requested_doctor,
        status: appt.status,
        consultType: teleconsult ? "teleconsult" : "in_person",
        meetingUrl:
          teleconsult && ["scheduled", "waiting", "in_consult"].includes(appt.status) ? (appt.meeting_url ?? null) : null,
        isPaid: !!appt.is_paid,
        holdDocuments: !!appt.release_docs_on_payment,
        paymentProofSent: !!appt.payment_proof_path,
        amountDuePhp: bill ? Number(bill.patient_due_php) : null,
        documents: chart.records
          .filter((r) => r.appointment_id === appt.id && r.clinical_notes && isPortalDocumentType(r.record_type))
          .sort((a, b) => a.created_at.localeCompare(b.created_at))
          .map((r) => ({ id: r.id, type: r.record_type as PortalVisit["documents"][number]["type"], createdAt: r.created_at, locked })),
      };
    });
  return { clinicId, patientInitials: initials(chart.patient.full_name), visits };
}

// ---------- view ----------

export async function getPortal(code: string, last4: string, now: Date): Promise<PortalResult<PortalView>> {
  if (!PORTAL_CODE_PATTERN.test(code)) return { ok: false, error: "not_found" };
  const supabase = anonClient();
  if (!supabase) {
    const check = demoVerify(code, last4, now);
    if (!check.ok) return check;
    const view = demoView(check.clinicId, check.patientId, now);
    if (!view) return { ok: false, error: "not_found" };
    demoLogAudit(check.clinicId, "patient.portal_viewed", "patients", check.patientId, {}, now);
    return { ok: true, value: view };
  }
  const { data, error } = await supabase.rpc("get_patient_portal", { p_code: code, p_last4: last4 });
  const row = asRow(data);
  if (error || !row) {
    console.error("get_patient_portal failed:", error?.message ?? "empty");
    return { ok: false, error: "unknown" };
  }
  if (row.error) return failure(row);
  const visits = (Array.isArray(row.visits) ? row.visits : []).map((raw) => {
    const v = asRow(raw) ?? {};
    const docs = Array.isArray(v.documents) ? v.documents : [];
    return {
      id: String(v.id),
      scheduledAt: String(v.scheduled_at),
      branch: str(v.branch_name),
      doctor: str(v.requested_doctor),
      status: String(v.status),
      consultType: v.consult_type === "teleconsult" ? "teleconsult" : "in_person",
      meetingUrl: str(v.meeting_url),
      isPaid: v.is_paid === true,
      holdDocuments: v.hold_documents === true,
      paymentProofSent: v.payment_proof_sent === true,
      amountDuePhp: v.amount_due_php == null ? null : Number(v.amount_due_php),
      documents: docs
        .map((d) => asRow(d) ?? {})
        .filter((d) => isPortalDocumentType(String(d.record_type)))
        .map((d) => ({
          id: String(d.id),
          type: String(d.record_type) as PortalVisit["documents"][number]["type"],
          createdAt: String(d.created_at),
          locked: d.locked === true,
        })),
    } satisfies PortalVisit;
  });
  return {
    ok: true,
    value: { clinicId: String(row.clinic_id), patientInitials: String(row.patient_initials ?? ""), visits },
  };
}

// ---------- document download ----------

type ClinicForDocs = Pick<
  ClinicRow,
  "id" | "slug" | "name" | "rx_logo_path" | "clinic_address" | "clinic_phone" | "theme_config"
>;

async function loadDocumentParts(clinicId: string, recordId: string, now: Date) {
  if (!anonClient()) {
    const clinic = demoClinicById(clinicId);
    const record = demoRecordById(clinicId, recordId, now);
    const chart = record ? demoPatient(clinicId, record.patient_id, now) : null;
    if (!clinic || !record || !chart) return null;
    const member = demoMembers(clinicId).find((m) => m.user_id === record.uploaded_by);
    const author: DocumentAuthor | null = member
      ? {
          displayName: member.display_name ?? null,
          specialty: member.specialty ?? null,
          prcNumber: member.prc_number ?? null,
          ptrNumber: member.ptr_number ?? null,
          s2Number: member.s2_number ?? null,
          signaturePath: member.signature_path ?? null,
        }
      : null;
    const requested = chart.appointments.find((a) => a.id === record.appointment_id)?.requested_doctor ?? null;
    return { mode: "demo" as const, clinic: clinic as ClinicForDocs, record, patient: chart.patient, author, requested };
  }

  const admin = createAdminClient();
  const { data: record } = await admin
    .from("medical_records")
    .select("*")
    .eq("id", recordId)
    .eq("clinic_id", clinicId)
    .maybeSingle<MedicalRecordRow>();
  if (!record?.clinical_notes) return null;
  const [{ data: clinic }, { data: patient }, { data: member }, { data: appt }] = await Promise.all([
    admin
      .from("clinics")
      .select("id, slug, name, rx_logo_path, clinic_address, clinic_phone, theme_config")
      .eq("id", clinicId)
      .maybeSingle<ClinicForDocs>(),
    admin.from("patients").select("*").eq("id", record.patient_id).eq("clinic_id", clinicId).maybeSingle<PatientRow>(),
    record.uploaded_by
      ? admin
          .from("clinic_members")
          .select("display_name, specialty, prc_number, ptr_number, s2_number, signature_path")
          .eq("clinic_id", clinicId)
          .eq("user_id", record.uploaded_by)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    record.appointment_id
      ? admin.from("appointments").select("requested_doctor").eq("id", record.appointment_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  if (!clinic || !patient) return null;
  const author: DocumentAuthor | null = member
    ? {
        displayName: member.display_name ?? null,
        specialty: member.specialty ?? null,
        prcNumber: member.prc_number ?? null,
        ptrNumber: member.ptr_number ?? null,
        s2Number: member.s2_number ?? null,
        signaturePath: member.signature_path ?? null,
      }
    : null;
  return {
    mode: "supabase" as const,
    clinic,
    record,
    patient,
    author,
    requested: (appt as { requested_doctor: string | null } | null)?.requested_doctor ?? null,
  };
}

/** The PDF of one of the patient's documents, after every portal check passes. */
export async function portalDocument(
  code: string,
  last4: string,
  recordId: string,
  siteClinicId: string,
  now: Date,
): Promise<PortalResult<{ bytes: Uint8Array; filename: string }>> {
  if (!PORTAL_CODE_PATTERN.test(code)) return { ok: false, error: "not_found" };
  const supabase = anonClient();
  let clinicId: string;
  if (!supabase) {
    const check = demoVerify(code, last4, now);
    if (!check.ok) return check;
    const view = demoView(check.clinicId, check.patientId, now);
    const doc = view?.visits.flatMap((v) => v.documents).find((d) => d.id === recordId);
    if (!doc) return { ok: false, error: "not_found" };
    if (doc.locked) return { ok: false, error: "unpaid" };
    clinicId = check.clinicId;
    demoLogAudit(clinicId, "medical_record.portal_downloaded", "medical_records", recordId, { patient_id: check.patientId }, now);
  } else {
    const { data, error } = await supabase.rpc("portal_document_access", {
      p_code: code,
      p_last4: last4,
      p_record_id: recordId,
    });
    const row = asRow(data);
    if (error || !row) {
      console.error("portal_document_access failed:", error?.message ?? "empty");
      return { ok: false, error: "unknown" };
    }
    if (row.error) return failure(row);
    clinicId = String(row.clinic_id);
  }
  // A code from one clinic never opens documents on another clinic's site.
  if (clinicId !== siteClinicId) return { ok: false, error: "not_found" };

  const parts = await loadDocumentParts(clinicId, recordId, now);
  if (!parts) return { ok: false, error: "not_found" };
  const bytes = await renderRecordDocument(
    { mode: parts.mode, clinic: parts.clinic, theme: parseThemeConfig(parts.clinic.theme_config) },
    { record: parts.record, patient: parts.patient, author: parts.author, requestedDoctor: parts.requested, now },
  );
  return { ok: true, value: { bytes, filename: recordFilename(parts.record) } };
}

// ---------- proof of payment ----------

export async function uploadPaymentProof(
  code: string,
  last4: string,
  appointmentId: string,
  siteClinicId: string,
  bytes: Uint8Array,
  now: Date,
): Promise<PortalResult<null> | { ok: false; error: "bad_image" }> {
  if (!PORTAL_CODE_PATTERN.test(code)) return { ok: false, error: "not_found" };
  const mime = sniffImage(bytes);
  if (!mime || bytes.length > PAYMENT_PROOF_MAX_BYTES || !isSafeImage(bytes, mime)) return { ok: false, error: "bad_image" };
  const ext = mime === "image/png" ? "png" : "jpg";

  const supabase = anonClient();
  if (!supabase) {
    const check = demoVerify(code, last4, now);
    if (!check.ok) return check;
    if (check.clinicId !== siteClinicId) return { ok: false, error: "not_found" };
    const visit = demoPatient(check.clinicId, check.patientId, now)?.appointments.find((a) => a.id === appointmentId);
    if (!visit) return { ok: false, error: "not_found" };
    if (visit.is_paid || ["cancelled", "no_show"].includes(visit.status)) return { ok: false, error: "not_allowed" };
    const path = paymentProofPath(check.clinicId, visit.id, crypto.randomUUID(), ext);
    demoSetPaymentProof(check.clinicId, visit.id, path, { bytes, mime }, now);
    return { ok: true, value: null };
  }

  const { data, error } = await supabase.rpc("portal_payment_target", {
    p_code: code,
    p_last4: last4,
    p_appointment_id: appointmentId,
  });
  const row = asRow(data);
  if (error || !row) {
    console.error("portal_payment_target failed:", error?.message ?? "empty");
    return { ok: false, error: "unknown" };
  }
  if (row.error) return failure(row);
  const clinicId = String(row.clinic_id);
  if (clinicId !== siteClinicId) return { ok: false, error: "not_found" };

  const admin = createAdminClient();
  const path = paymentProofPath(clinicId, appointmentId, crypto.randomUUID(), ext);
  const upload = await admin.storage.from(PAYMENT_PROOF_BUCKET).upload(path, bytes, { contentType: mime, upsert: false });
  if (upload.error) {
    console.error("payment proof upload failed:", upload.error.message);
    return { ok: false, error: "unknown" };
  }
  const saved = await admin.rpc("record_payment_proof", { p_appointment_id: appointmentId, p_path: path });
  if (saved.error) {
    await admin.storage.from(PAYMENT_PROOF_BUCKET).remove([path]);
    console.error("record_payment_proof failed:", saved.error.message);
    return { ok: false, error: "unknown" };
  }
  const previous = str(row.previous_path);
  if (previous && previous.startsWith(`${clinicId}/${appointmentId}/`)) {
    await admin.storage.from(PAYMENT_PROOF_BUCKET).remove([previous]);
  }
  return { ok: true, value: null };
}
