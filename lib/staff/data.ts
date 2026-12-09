import "server-only";

import type {
  AppointmentRow,
  AppointmentStatus,
  MedicalRecordRow,
  PatientRow,
  RecordType,
} from "@/types/database";
import type { NoteType } from "@/lib/consult/notes";
import {
  DemoError,
  demoAddWalkIn,
  demoAppointment,
  demoAppointmentsToday,
  demoFileBytes,
  demoSaveNote,
  demoCounts,
  demoCreateUpload,
  demoFinalize,
  demoPatient,
  demoSearchPatients,
  demoSetStatus,
  demoUsedBytes,
  demoViewUrl,
} from "@/lib/demo/staff-store";
import { demoMembers } from "@/lib/demo/clinic-registry";
import { toQueueItem } from "@/lib/queue/map";
import { seatCounts } from "@/lib/settings/limits";
import type { QueueItem } from "@/lib/queue/rules";
import {
  DEMO_MAX_RECORD_BYTES,
  MAX_RECORD_BYTES,
  RECORDS_BUCKET,
  SIGNED_URL_SECONDS,
  buildRecordPath,
  checkFile,
  type UploadErrorReason,
} from "@/lib/records/rules";
import { createClient } from "@/lib/supabase/server";
import { getManilaDayRange } from "@/lib/time";
import { isTrialEnded } from "@/lib/trial";
import { logAudit } from "./audit";
import type { StaffContext } from "./context";

/**
 * Staff data access. Every function takes the StaffContext and runs either
 * against Supabase as the signed-in user (RLS applies; never the service
 * role) or against the in-memory demo store.
 */

async function db() {
  const supabase = await createClient();
  if (!supabase) throw new Error("Supabase is not configured");
  return supabase;
}

/** Postgres RAISE messages from 003 come back as error.message. */
function reasonOf(error: { message?: string } | null | undefined): string {
  const message = error?.message ?? "unknown";
  return /^[a-z_]+$/.test(message) ? message : "unknown";
}

export class StaffDataError extends Error {}

// -----------------------------------------------------------------------------
// Dashboard
// -----------------------------------------------------------------------------

export async function getDashboardCounts(ctx: StaffContext, now: Date) {
  if (ctx.mode === "demo") {
    const counts = demoCounts(ctx.clinic.id, now);
    const seats = seatCounts(demoMembers(ctx.clinic.id));
    return { doctors: seats.doctors, staff: seats.staff, ...counts };
  }
  const supabase = await db();
  const today = getManilaDayRange(now);
  const [doctors, staff, patients, appointmentsToday] = await Promise.all([
    supabase
      .from("clinic_members")
      .select("id", { count: "exact", head: true })
      .eq("clinic_id", ctx.clinic.id)
      .eq("role", "doctor")
      .eq("is_active", true),
    supabase
      .from("clinic_members")
      .select("id", { count: "exact", head: true })
      .eq("clinic_id", ctx.clinic.id)
      .eq("role", "secretary")
      .eq("is_active", true),
    supabase.from("patients").select("id", { count: "exact", head: true }).eq("clinic_id", ctx.clinic.id),
    supabase
      .from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("clinic_id", ctx.clinic.id)
      .gte("scheduled_at", today.start)
      .lt("scheduled_at", today.end),
  ]);
  return {
    doctors: doctors.count ?? 0,
    staff: staff.count ?? 0,
    patients: patients.count ?? 0,
    appointmentsToday: appointmentsToday.count ?? 0,
    usedBytes: ctx.clinic.storage_used_bytes,
  };
}

// -----------------------------------------------------------------------------
// Queue
// -----------------------------------------------------------------------------

export async function listTodayQueue(ctx: StaffContext, now: Date): Promise<QueueItem[]> {
  if (ctx.mode === "demo") {
    const { appointments, patients } = demoAppointmentsToday(ctx.clinic.id, now);
    return appointments.map((appt) => toQueueItem({ ...appt }, patients.get(appt.patient_id)));
  }
  const supabase = await db();
  const today = getManilaDayRange(now);
  const { data: appointments, error } = await supabase
    .from("appointments")
    .select("*")
    .eq("clinic_id", ctx.clinic.id)
    .gte("scheduled_at", today.start)
    .lt("scheduled_at", today.end)
    .order("scheduled_at")
    .limit(500);
  if (error) throw new StaffDataError(error.message);
  if (!appointments.length) return [];

  const patientIds = [...new Set(appointments.map((appt) => appt.patient_id))];
  const { data: patients } = await supabase
    .from("patients")
    .select("id, full_name, birth_date, sex, senior_pwd_id")
    .in("id", patientIds);
  const byId = new Map((patients ?? []).map((patient) => [patient.id, patient]));
  return appointments.map((appt) => toQueueItem(appt, byId.get(appt.patient_id)));
}

export type MutationResult = { ok: true } | { ok: false; reason: string };

export async function setQueueStatus(
  ctx: StaffContext,
  appointmentId: string,
  status: AppointmentStatus,
  now: Date,
): Promise<MutationResult> {
  if (ctx.mode === "demo") {
    try {
      demoSetStatus(ctx.clinic.id, appointmentId, status, now);
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: error instanceof DemoError ? error.message : "unknown" };
    }
  }
  const supabase = await db();
  const { error } = await supabase.rpc("set_queue_status", {
    p_appointment_id: appointmentId,
    p_status: status,
  });
  return error ? { ok: false, reason: reasonOf(error) } : { ok: true };
}

export type WalkInInput = {
  fullName: string;
  mobile: string | null;
  birthDate: string | null;
  branch: string | null;
  doctor: string | null;
  hmo: string | null;
};

export async function addWalkIn(
  ctx: StaffContext,
  input: WalkInInput,
  now: Date,
): Promise<MutationResult & { queueNumber?: number | null }> {
  if (isTrialEnded(ctx.clinic, now)) return { ok: false, reason: "trial_ended" };
  // Branch, doctor and HMO must be ones the clinic publishes.
  if (ctx.theme.branches.length && !ctx.theme.branches.some((branch) => branch.name === input.branch)) {
    return { ok: false, reason: "invalid_branch" };
  }
  if (input.doctor && !ctx.theme.doctors.some((doctor) => doctor.name === input.doctor)) {
    return { ok: false, reason: "invalid_doctor" };
  }
  if (input.hmo && !ctx.theme.hmos.includes(input.hmo)) input.hmo = null;

  if (ctx.mode === "demo") {
    try {
      const appt = demoAddWalkIn(ctx.clinic.id, input, now);
      return { ok: true, queueNumber: appt.queue_number };
    } catch (error) {
      return { ok: false, reason: error instanceof DemoError ? error.message : "unknown" };
    }
  }
  const supabase = await db();
  const { data, error } = await supabase.rpc("add_walk_in", {
    p_clinic_id: ctx.clinic.id,
    p_full_name: input.fullName,
    p_mobile: input.mobile,
    p_birth_date: input.birthDate,
    p_branch: input.branch,
    p_doctor: input.doctor,
    p_hmo: input.hmo,
  });
  if (error) return { ok: false, reason: reasonOf(error) };
  return { ok: true, queueNumber: data?.queue_number ?? null };
}

// -----------------------------------------------------------------------------
// Patients
// -----------------------------------------------------------------------------

/** Letters, digits, spaces and . ' - only: safe inside a PostgREST or() filter. */
export function cleanSearch(raw: string): string {
  return raw
    .normalize("NFC")
    .replace(/[^\p{L}\p{N} .'-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

export async function searchPatients(ctx: StaffContext, rawQuery: string, now: Date): Promise<PatientRow[]> {
  const query = cleanSearch(rawQuery);
  if (ctx.mode === "demo") return demoSearchPatients(ctx.clinic.id, query, now);

  const supabase = await db();
  let request = supabase.from("patients").select("*").eq("clinic_id", ctx.clinic.id);
  if (query) {
    const digits = query.replace(/\D/g, "");
    const filters = [`full_name.ilike.%${query}%`];
    if (digits.length >= 3) filters.push(`mobile_number.ilike.%${digits}%`);
    request = request.or(filters.join(","));
  }
  const { data, error } = await request.order("full_name").limit(50);
  if (error) throw new StaffDataError(error.message);
  return data;
}

export type PatientChart = {
  patient: PatientRow;
  appointments: AppointmentRow[];
  records: MedicalRecordRow[];
};

export async function getPatientChart(ctx: StaffContext, patientId: string, now: Date): Promise<PatientChart | null> {
  if (ctx.mode === "demo") return demoPatient(ctx.clinic.id, patientId, now);

  const supabase = await db();
  const { data: patient } = await supabase
    .from("patients")
    .select("*")
    .eq("clinic_id", ctx.clinic.id)
    .eq("id", patientId)
    .maybeSingle();
  if (!patient) return null;

  const [appointments, records] = await Promise.all([
    supabase
      .from("appointments")
      .select("*")
      .eq("patient_id", patientId)
      .order("scheduled_at", { ascending: false })
      .limit(20),
    supabase
      .from("medical_records")
      .select("*")
      .eq("patient_id", patientId)
      .order("created_at", { ascending: false })
      .limit(200),
  ]);
  return { patient, appointments: appointments.data ?? [], records: records.data ?? [] };
}

// -----------------------------------------------------------------------------
// Records: direct-to-storage uploads
// -----------------------------------------------------------------------------

export function maxUploadBytes(ctx: StaffContext): number {
  return ctx.mode === "demo" ? DEMO_MAX_RECORD_BYTES : MAX_RECORD_BYTES;
}

/** Fresh usage, not the per-request snapshot, so two desks see each other's uploads. */
async function currentUsage(ctx: StaffContext, now: Date): Promise<{ used: number; quota: number }> {
  if (ctx.mode === "demo") {
    return { used: demoUsedBytes(ctx.clinic.id, now), quota: ctx.clinic.storage_quota_bytes };
  }
  const supabase = await db();
  const { data } = await supabase
    .from("clinics")
    .select("storage_used_bytes, storage_quota_bytes")
    .eq("id", ctx.clinic.id)
    .single();
  return {
    used: data?.storage_used_bytes ?? ctx.clinic.storage_used_bytes,
    quota: data?.storage_quota_bytes ?? ctx.clinic.storage_quota_bytes,
  };
}

export type UploadTarget =
  | {
      ok: true;
      path: string;
      url: string;
      headers: Record<string, string>;
    }
  | { ok: false; reason: UploadErrorReason };

export async function createUploadTarget(
  ctx: StaffContext,
  patientId: string,
  file: { size: number; type: string },
  now: Date,
): Promise<UploadTarget> {
  if (isTrialEnded(ctx.clinic, now)) return { ok: false, reason: "trial_ended" };
  const check = checkFile(file, await currentUsage(ctx, now), maxUploadBytes(ctx));
  if (!check.ok) return check;

  const path = buildRecordPath(ctx.clinic.id, patientId, crypto.randomUUID(), file.type);
  const headers = { "content-type": file.type, "x-upsert": "false", "cache-control": "max-age=3600" };

  if (ctx.mode === "demo") {
    try {
      const key = demoCreateUpload(ctx.clinic.id, patientId, path, file.size, file.type, now);
      return { ok: true, path, url: `/api/demo/uploads/${key}`, headers };
    } catch {
      return { ok: false, reason: "not_found" };
    }
  }

  const supabase = await db();
  // RLS: patients is scoped to the user's clinics, so this also proves access.
  const { data: patient } = await supabase
    .from("patients")
    .select("id")
    .eq("clinic_id", ctx.clinic.id)
    .eq("id", patientId)
    .maybeSingle();
  if (!patient) return { ok: false, reason: "not_found" };

  const { data, error } = await supabase.storage.from(RECORDS_BUCKET).createSignedUploadUrl(path);
  if (error || !data) {
    console.error("createSignedUploadUrl failed:", error?.message);
    return { ok: false, reason: "unknown" };
  }
  return { ok: true, path, url: data.signedUrl, headers };
}

export type FinalizeResult = { ok: true; recordId: string } | { ok: false; reason: UploadErrorReason };

export async function finalizeUpload(
  ctx: StaffContext,
  input: { patientId: string; path: string; recordType: RecordType; title: string },
  now: Date,
): Promise<FinalizeResult> {
  if (ctx.mode === "demo") {
    try {
      const record = demoFinalize(
        ctx.clinic.id,
        input.patientId,
        input.path,
        input.recordType,
        input.title,
        ctx.clinic.storage_quota_bytes,
        now,
      );
      return { ok: true, recordId: record.id };
    } catch (error) {
      return { ok: false, reason: asUploadReason(error instanceof DemoError ? error.message : "unknown") };
    }
  }

  const supabase = await db();
  const { data, error } = await supabase.rpc("finalize_record_upload", {
    p_patient_id: input.patientId,
    p_storage_path: input.path,
    p_record_type: input.recordType,
    p_title: input.title,
  });
  if (error || !data) {
    const reason = asUploadReason(reasonOf(error));
    // Do not leave an unrecorded file behind (it would still count against the quota).
    if (reason !== "upload_missing") {
      await supabase.storage.from(RECORDS_BUCKET).remove([input.path]);
    }
    return { ok: false, reason };
  }
  return { ok: true, recordId: data.id };
}

function asUploadReason(reason: string): UploadErrorReason {
  const known: UploadErrorReason[] = [
    "trial_ended",
    "over_quota",
    "not_found",
    "invalid_title",
    "invalid_type",
    "upload_missing",
    "upload_failed",
  ];
  if (reason === "invalid_path" || reason === "already_saved") return "unknown";
  return (known as string[]).includes(reason) ? (reason as UploadErrorReason) : "unknown";
}

/** Short-lived link to one record, logged in the audit trail (RA 10173). */
export async function getRecordViewUrl(ctx: StaffContext, recordId: string, now: Date): Promise<string | null> {
  if (ctx.mode === "demo") return demoViewUrl(ctx.clinic.id, recordId, now);

  const supabase = await db();
  const { data: record } = await supabase
    .from("medical_records")
    .select("id, clinic_id, storage_path")
    .eq("clinic_id", ctx.clinic.id)
    .eq("id", recordId)
    .maybeSingle();
  if (!record?.storage_path) return null;

  const { data, error } = await supabase.storage
    .from(RECORDS_BUCKET)
    .createSignedUrl(record.storage_path, SIGNED_URL_SECONDS);
  if (error || !data) return null;

  await logAudit(ctx, "medical_record.viewed", "medical_records", record.id, {}, now);
  return data.signedUrl;
}

export async function getUsage(ctx: StaffContext, now: Date) {
  return currentUsage(ctx, now);
}

// -----------------------------------------------------------------------------
// Sprint 4: consult view
// -----------------------------------------------------------------------------

export type ConsultData = PatientChart & { appointment: AppointmentRow };

export async function getConsult(ctx: StaffContext, appointmentId: string, now: Date): Promise<ConsultData | null> {
  if (ctx.mode === "demo") return demoAppointment(ctx.clinic.id, appointmentId, now);

  const supabase = await db();
  const { data: appointment } = await supabase
    .from("appointments")
    .select("*")
    .eq("clinic_id", ctx.clinic.id)
    .eq("id", appointmentId)
    .maybeSingle();
  if (!appointment) return null;
  const chart = await getPatientChart(ctx, appointment.patient_id, now);
  return chart ? { appointment, ...chart } : null;
}

export async function saveClinicalNote(
  ctx: StaffContext,
  input: { appointmentId: string; type: NoteType; title: string; text: string; restDays?: number | null },
  now: Date,
): Promise<{ ok: true; recordId: string; patientId: string } | { ok: false; reason: string }> {
  if (isTrialEnded(ctx.clinic, now)) return { ok: false, reason: "trial_ended" };
  if (ctx.mode === "demo") {
    try {
      const record = demoSaveNote(ctx.clinic.id, input.appointmentId, input.type, input.title, input.text, now, {
        restDays: input.restDays ?? null,
        authorId: ctx.userId,
      });
      return { ok: true, recordId: record.id, patientId: record.patient_id };
    } catch (error) {
      return { ok: false, reason: error instanceof DemoError ? error.message : "unknown" };
    }
  }
  const supabase = await db();
  const { data, error } = await supabase.rpc("save_clinical_note", {
    p_appointment_id: input.appointmentId,
    p_record_type: input.type,
    p_title: input.title,
    p_notes: input.text,
    p_rest_days: input.restDays ?? null,
  });
  if (error || !data) return { ok: false, reason: reasonOf(error) };
  return { ok: true, recordId: data.id, patientId: data.patient_id };
}

/** One record (RLS hides note text from secretaries). */
export async function getRecord(ctx: StaffContext, recordId: string, now: Date): Promise<MedicalRecordRow | null> {
  if (ctx.mode === "demo") {
    return (
      demoAppointmentRecords(ctx, now).find((record) => record.id === recordId) ?? null
    );
  }
  const supabase = await db();
  const { data } = await supabase
    .from("medical_records")
    .select("*")
    .eq("clinic_id", ctx.clinic.id)
    .eq("id", recordId)
    .maybeSingle();
  return data;
}

function demoAppointmentRecords(ctx: StaffContext, now: Date): MedicalRecordRow[] {
  // The demo store keeps records per patient; search every chart in the clinic.
  return demoSearchPatients(ctx.clinic.id, "", now).flatMap(
    (patient) => demoPatient(ctx.clinic.id, patient.id, now)?.records ?? [],
  );
}

// -----------------------------------------------------------------------------
// Sprint 4: export (every record, not just the latest 200)
// -----------------------------------------------------------------------------

export async function getFullChart(ctx: StaffContext, patientId: string, now: Date): Promise<PatientChart | null> {
  if (ctx.mode === "demo") return demoPatient(ctx.clinic.id, patientId, now);

  const supabase = await db();
  const { data: patient } = await supabase
    .from("patients")
    .select("*")
    .eq("clinic_id", ctx.clinic.id)
    .eq("id", patientId)
    .maybeSingle();
  if (!patient) return null;
  const [appointments, records] = await Promise.all([
    supabase.from("appointments").select("*").eq("patient_id", patientId).order("scheduled_at").limit(2000),
    supabase.from("medical_records").select("*").eq("patient_id", patientId).order("created_at").limit(2000),
  ]);
  if (appointments.error || records.error) throw new StaffDataError("chart_load_failed");
  return { patient, appointments: appointments.data, records: records.data };
}

/** Bytes of one stored file, read as the signed-in user (RLS applies). */
export async function readRecordFile(ctx: StaffContext, path: string, now: Date): Promise<Uint8Array | null> {
  if (ctx.mode === "demo") return demoFileBytes(ctx.clinic.id, path, now)?.bytes ?? null;
  const supabase = await db();
  const { data, error } = await supabase.storage.from(RECORDS_BUCKET).download(path);
  if (error || !data) return null;
  return new Uint8Array(await data.arrayBuffer());
}
