import "server-only";

import type {
  AppointmentRow,
  AppointmentStatus,
  MedicalRecordRow,
  PatientRow,
  PlanTier,
  RecordType,
} from "@/types/database";
import { DEMO_TENANTS } from "@/lib/demo-tenants";
import { canTransition } from "@/lib/queue/rules";
import { ALLOWED_MIME, DEMO_MAX_RECORD_BYTES, SIGNED_URL_SECONDS, isRecordPathFor } from "@/lib/records/rules";
import { parseThemeConfig } from "@/lib/theme";
import { getManilaDayRange } from "@/lib/time";
import { placeholderPdf } from "./placeholder-pdf";

/**
 * In-memory stand-in for the staff side of Supabase, used only in demo mode
 * (no Supabase configured). Lives on globalThis so route handlers and server
 * actions share it, and resets each Manila day. On a multi-instance host each
 * instance has its own copy; that is fine for a sales demo. All people are
 * fictional.
 */

type StoredFile = { bytes: Uint8Array; mime: string };

type ClinicState = {
  usedBytes: number;
  patients: PatientRow[];
  appointments: AppointmentRow[];
  records: MedicalRecordRow[];
  files: Map<string, StoredFile>;
  audit: { action: string; target: string; at: string }[];
};

type UploadTicket = {
  clinicId: string;
  patientId: string;
  path: string;
  size: number;
  mime: string;
  expires: number;
};

type ViewTicket = { clinicId: string; path: string; expires: number };

type Store = {
  day: string;
  clinics: Map<string, ClinicState>;
  uploads: Map<string, UploadTicket>;
  views: Map<string, ViewTicket>;
};

const GLOBAL_KEY = "__clinicSuiteDemoStaffStore";
const globalStore = globalThis as unknown as Record<string, Store | undefined>;

function store(now: Date): Store {
  const day = getManilaDayRange(now).start;
  let current = globalStore[GLOBAL_KEY];
  if (!current || current.day !== day) {
    current = { day, clinics: new Map(), uploads: new Map(), views: new Map() };
    globalStore[GLOBAL_KEY] = current;
  }
  return current;
}

export class DemoError extends Error {}

function clinicState(clinicId: string, now: Date): ClinicState {
  const s = store(now);
  let state = s.clinics.get(clinicId);
  if (!state) {
    state = seedClinic(clinicId, now);
    s.clinics.set(clinicId, state);
  }
  return state;
}

// -----------------------------------------------------------------------------
// Seed
// -----------------------------------------------------------------------------

const SEED_USED_BYTES: Record<PlanTier, number> = {
  A: 1288490188,
  B: 9663676416,
  C: 45097156608,
};

type PatientSpec = [name: string, birthDate: string, sex: "F" | "M", seniorPwd?: string];

const PATIENTS: Record<PlanTier, PatientSpec[]> = {
  A: [
    ["Andrea Villanueva", "1994-03-12", "F"],
    ["Bea Navarro", "1989-11-02", "F"],
    ["Carla Dizon", "1997-07-21", "F"],
    ["Divine Ocampo", "1991-01-30", "F"],
    ["Ella Pascual", "1985-05-14", "F"],
    ["Faye Robles", "1999-09-09", "F"],
    ["Gia Manalo", "1993-12-03", "F"],
    ["Hazel Bernardo", "1996-02-08", "F"],
    ["Iris Valencia", "1987-10-26", "F"],
    ["Joy Mallari", "1992-06-15", "F"],
  ],
  B: [
    ["Miguel Santiago", "2019-06-21", "M"],
    ["Sofia Aquino", "2021-01-15", "F"],
    ["Lolo Ernesto Valdez", "1955-08-30", "M", "SC-DEMO-0001"],
    ["Gabriel Flores", "2023-04-02", "M"],
    ["Isabel Torres", "2017-10-11", "F"],
    ["Rafael Domingo", "2015-02-27", "M"],
    ["Bianca Castro", "2020-08-19", "F"],
    ["Liam Ramos", "2024-03-05", "M"],
    ["Chloe Mendiola", "2018-12-12", "F"],
    ["Nathan Reyes-Ong", "2022-09-30", "M"],
  ],
  C: [
    ["Antonio Mercado", "1972-04-09", "M"],
    ["Lourdes Fernandez", "1950-12-25", "F", "SC-DEMO-0002"],
    ["Patricia Gomez", "2001-07-17", "F", "PWD-DEMO-0001"],
    ["Jericho Salazar", "1988-06-06", "M"],
    ["Kristine Uy", "1995-11-23", "F"],
    ["Nestor Aguilar", "1963-03-18", "M", "SC-DEMO-0003"],
    ["Rowena dela Cruz", "1979-09-01", "F"],
    ["Vincent Lopez", "1990-02-14", "M"],
    ["Trisha Morales", "2003-05-28", "F"],
    ["Wilfredo Santos", "1958-07-04", "M", "SC-DEMO-0004"],
  ],
};

/** Status and minutes relative to "now" for each seeded visit. */
const VISIT_PLAN: { status: AppointmentStatus; offset: number; walkIn?: boolean }[] = [
  { status: "completed", offset: -150 },
  { status: "completed", offset: -110 },
  { status: "no_show", offset: -90 },
  { status: "in_consult", offset: -60 },
  { status: "waiting", offset: -40 },
  { status: "waiting", offset: -25, walkIn: true },
  { status: "waiting", offset: -10 },
  { status: "scheduled", offset: 30 },
  { status: "scheduled", offset: 60 },
  { status: "scheduled", offset: 90 },
];

const HMOS = ["Maxicare", "Intellicare", "MediCard", "PhilCare"];

let idCounter = 0;
function demoId(prefix: string): string {
  idCounter += 1;
  const tail = (Date.now().toString(16) + idCounter.toString(16).padStart(6, "0")).slice(-12).padStart(12, "0");
  return `${prefix}-0000-4000-8000-${tail}`;
}

function iso(date: Date): string {
  return date.toISOString();
}

function seedClinic(clinicId: string, now: Date): ClinicState {
  const tenant = DEMO_TENANTS.find((clinic) => clinic.id === clinicId);
  if (!tenant) throw new DemoError("not_found");
  const theme = parseThemeConfig(tenant.theme_config);
  const tier = tenant.plan_tier;
  const created = iso(new Date(now.getTime() - 120 * 86400000));

  const patients: PatientRow[] = PATIENTS[tier].map(([name, birthDate, sex, seniorPwd], i) => ({
    id: demoId("d2000000"),
    clinic_id: clinicId,
    full_name: name,
    birth_date: birthDate,
    sex,
    mobile_number: `0917000${String(1000 + i + (tier === "A" ? 0 : tier === "B" ? 100 : 200)).padStart(4, "0")}`,
    senior_pwd_id: seniorPwd ?? null,
    notes: null,
    created_at: created,
  }));

  const day = getManilaDayRange(now);
  const dayStart = new Date(day.start).getTime();
  const dayEnd = new Date(day.end).getTime() - 15 * 60000;
  const roundTo15 = (ms: number) => Math.round(ms / 900000) * 900000;

  const queueCounters = new Map<string, number>();
  const appointments: AppointmentRow[] = [];
  VISIT_PLAN.forEach((visit, i) => {
    const patient = patients[i % patients.length];
    const doctor = theme.doctors.length ? theme.doctors[i % theme.doctors.length] : null;
    const branchId = doctor?.branches.length ? doctor.branches[i % doctor.branches.length] : theme.branches[0]?.id;
    const branch = theme.branches.find((item) => item.id === branchId)?.name ?? null;
    const scheduled = Math.min(Math.max(roundTo15(now.getTime() + visit.offset * 60000), dayStart), dayEnd);

    let queueNumber: number | null = null;
    if (visit.status !== "scheduled") {
      const key = branch ?? "";
      queueNumber = (queueCounters.get(key) ?? 0) + 1;
      queueCounters.set(key, queueNumber);
    }
    const checkedIn = queueNumber ? new Date(scheduled - 10 * 60000) : null;

    appointments.push({
      id: demoId("d3000000"),
      clinic_id: clinicId,
      patient_id: patient.id,
      doctor_id: null,
      scheduled_at: iso(new Date(scheduled)),
      visit_type: visit.walkIn ? "walk_in" : "online_booking",
      queue_number: queueNumber,
      status: visit.status,
      hmo_provider: i % 3 === 0 ? (theme.hmos[i % Math.max(theme.hmos.length, 1)] ?? HMOS[0]) : null,
      fee_php: null,
      branch_name: branch,
      requested_doctor: doctor?.name ?? null,
      booking_ref: visit.walkIn ? null : `BK-D${String(100 + i)}${tier}`,
      queue_date: queueNumber ? day.start.slice(0, 10) : null,
      checked_in_at: checkedIn && visit.status !== "no_show" ? iso(checkedIn) : null,
      consult_started_at:
        visit.status === "in_consult" || visit.status === "completed" ? iso(new Date(scheduled + 5 * 60000)) : null,
      completed_at: visit.status === "completed" ? iso(new Date(scheduled + 25 * 60000)) : null,
      created_at: created,
    });
  });

  const files = new Map<string, StoredFile>();
  const records: MedicalRecordRow[] = [];
  const seedRecords: [RecordType, string][] = [
    ["lab_result", "Complete blood count"],
    ["imaging", "Ultrasound report"],
    ["prescription", "Prescription"],
  ];
  patients.slice(0, 3).forEach((patient, i) => {
    const [type, title] = seedRecords[i];
    const fileId = crypto.randomUUID();
    const path = `${clinicId}/${patient.id}/${fileId}.pdf`;
    const bytes = placeholderPdf([
      title,
      `${tenant.name} (demo)`,
      "Fictional sample record for the ClinicSuite PH sales demo.",
      "No real patient data.",
    ]);
    files.set(path, { bytes, mime: "application/pdf" });
    records.push({
      id: demoId("d5000000"),
      clinic_id: clinicId,
      patient_id: patient.id,
      appointment_id: null,
      record_type: type,
      title,
      clinical_notes: null,
      storage_path: path,
      file_size_bytes: bytes.byteLength,
      mime_type: "application/pdf",
      uploaded_by: null,
      created_at: iso(new Date(now.getTime() - (i + 3) * 86400000)),
    });
  });

  return {
    usedBytes: SEED_USED_BYTES[tier],
    patients,
    appointments,
    records,
    files,
    audit: [],
  };
}

// -----------------------------------------------------------------------------
// Queue
// -----------------------------------------------------------------------------

export function demoAppointmentsToday(clinicId: string, now: Date) {
  const state = clinicState(clinicId, now);
  const day = getManilaDayRange(now);
  const appointments = state.appointments.filter(
    (appt) => appt.scheduled_at >= day.start && appt.scheduled_at < day.end,
  );
  const patients = new Map(state.patients.map((patient) => [patient.id, patient]));
  return { appointments, patients };
}

export function demoSetStatus(clinicId: string, appointmentId: string, status: AppointmentStatus, now: Date) {
  const state = clinicState(clinicId, now);
  const appt = state.appointments.find((item) => item.id === appointmentId);
  if (!appt) throw new DemoError("not_found");
  if (appt.status === status) return appt;
  if (!canTransition(appt.status, status)) throw new DemoError("invalid_transition");

  const day = getManilaDayRange(now);
  if (status === "waiting" && appt.queue_number == null) {
    if (appt.scheduled_at < day.start || appt.scheduled_at >= day.end) throw new DemoError("not_today");
    const queueDate = day.start.slice(0, 10);
    const max = Math.max(
      0,
      ...state.appointments
        .filter((item) => item.queue_date === queueDate && (item.branch_name ?? "") === (appt.branch_name ?? ""))
        .map((item) => item.queue_number ?? 0),
    );
    appt.queue_number = max + 1;
    appt.queue_date = queueDate;
  }
  const stamp = now.toISOString();
  if (status === "waiting") {
    appt.checked_in_at ??= stamp;
    appt.consult_started_at = null;
  }
  if (status === "in_consult") {
    appt.consult_started_at ??= stamp;
    appt.completed_at = null;
  }
  if (status === "completed") appt.completed_at = stamp;
  appt.status = status;
  state.audit.push({ action: `queue.status.${status}`, target: appt.id, at: stamp });
  return appt;
}

export type DemoWalkIn = {
  fullName: string;
  mobile: string | null;
  birthDate: string | null;
  branch: string | null;
  doctor: string | null;
  hmo: string | null;
};

export function demoAddWalkIn(clinicId: string, input: DemoWalkIn, now: Date) {
  const state = clinicState(clinicId, now);
  let patient = input.mobile
    ? state.patients.find(
        (item) =>
          item.mobile_number === input.mobile && item.full_name.toLowerCase() === input.fullName.toLowerCase(),
      )
    : undefined;
  if (!patient) {
    patient = {
      id: demoId("d2000000"),
      clinic_id: clinicId,
      full_name: input.fullName,
      birth_date: input.birthDate,
      sex: null,
      mobile_number: input.mobile,
      senior_pwd_id: null,
      notes: null,
      created_at: now.toISOString(),
    };
    state.patients.push(patient);
  }
  const appt: AppointmentRow = {
    id: demoId("d3000000"),
    clinic_id: clinicId,
    patient_id: patient.id,
    doctor_id: null,
    scheduled_at: now.toISOString(),
    visit_type: "walk_in",
    queue_number: null,
    status: "scheduled",
    hmo_provider: input.hmo,
    fee_php: null,
    branch_name: input.branch,
    requested_doctor: input.doctor,
    booking_ref: null,
    queue_date: null,
    checked_in_at: null,
    consult_started_at: null,
    completed_at: null,
    created_at: now.toISOString(),
  };
  state.appointments.push(appt);
  return demoSetStatus(clinicId, appt.id, "waiting", now);
}

// -----------------------------------------------------------------------------
// Patients & records
// -----------------------------------------------------------------------------

export function demoCounts(clinicId: string, now: Date) {
  const state = clinicState(clinicId, now);
  return {
    patients: state.patients.length,
    appointmentsToday: demoAppointmentsToday(clinicId, now).appointments.length,
    usedBytes: state.usedBytes,
  };
}

export function demoUsedBytes(clinicId: string, now: Date): number {
  return clinicState(clinicId, now).usedBytes;
}

export function demoSearchPatients(clinicId: string, query: string, now: Date): PatientRow[] {
  const state = clinicState(clinicId, now);
  const q = query.toLowerCase();
  const digits = query.replace(/\D/g, "");
  return state.patients
    .filter(
      (patient) =>
        !q ||
        patient.full_name.toLowerCase().includes(q) ||
        (digits.length >= 3 && (patient.mobile_number ?? "").includes(digits)),
    )
    .sort((a, b) => a.full_name.localeCompare(b.full_name))
    .slice(0, 50);
}

export function demoPatient(clinicId: string, patientId: string, now: Date) {
  const state = clinicState(clinicId, now);
  const patient = state.patients.find((item) => item.id === patientId);
  if (!patient) return null;
  return {
    patient,
    appointments: state.appointments
      .filter((item) => item.patient_id === patientId)
      .sort((a, b) => b.scheduled_at.localeCompare(a.scheduled_at)),
    records: state.records
      .filter((item) => item.patient_id === patientId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at)),
  };
}

function token(): string {
  return crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
}

export function demoCreateUpload(
  clinicId: string,
  patientId: string,
  path: string,
  size: number,
  mime: string,
  now: Date,
): string {
  const state = clinicState(clinicId, now);
  if (!state.patients.some((item) => item.id === patientId)) throw new DemoError("not_found");
  if (!isRecordPathFor(path, clinicId, patientId)) throw new DemoError("unknown");
  const key = token();
  store(now).uploads.set(key, { clinicId, patientId, path, size, mime, expires: now.getTime() + 2 * 3600000 });
  return key;
}

/** Receives the bytes for a signed demo upload (the stand-in for a storage PUT). */
export function demoReceiveUpload(key: string, bytes: Uint8Array, mime: string, now: Date): string | null {
  const ticket = store(now).uploads.get(key);
  if (!ticket || ticket.expires < now.getTime()) return "upload_missing";
  if (bytes.byteLength !== ticket.size || bytes.byteLength > DEMO_MAX_RECORD_BYTES) return "upload_failed";
  if (mime !== ticket.mime || !(mime in ALLOWED_MIME)) return "file_type";
  const state = clinicState(ticket.clinicId, now);
  if (!state.files.has(ticket.path)) {
    state.files.set(ticket.path, { bytes, mime });
    state.usedBytes += bytes.byteLength; // like the storage.objects trigger
  }
  store(now).uploads.delete(key);
  return null;
}

export function demoFinalize(
  clinicId: string,
  patientId: string,
  path: string,
  recordType: RecordType,
  title: string,
  quota: number,
  now: Date,
): MedicalRecordRow {
  const state = clinicState(clinicId, now);
  if (!state.patients.some((item) => item.id === patientId)) throw new DemoError("not_found");
  if (!isRecordPathFor(path, clinicId, patientId)) throw new DemoError("unknown");
  if (state.records.some((item) => item.storage_path === path)) throw new DemoError("already_saved");
  const file = state.files.get(path);
  if (!file) throw new DemoError("upload_missing");
  if (state.usedBytes > quota) {
    state.files.delete(path);
    state.usedBytes -= file.bytes.byteLength;
    throw new DemoError("over_quota");
  }
  const record: MedicalRecordRow = {
    id: demoId("d5000000"),
    clinic_id: clinicId,
    patient_id: patientId,
    appointment_id: null,
    record_type: recordType,
    title,
    clinical_notes: null,
    storage_path: path,
    file_size_bytes: file.bytes.byteLength,
    mime_type: file.mime,
    uploaded_by: null,
    created_at: now.toISOString(),
  };
  state.records.push(record);
  state.audit.push({ action: "medical_record.uploaded", target: record.id, at: now.toISOString() });
  return record;
}

export function demoViewUrl(clinicId: string, recordId: string, now: Date): string | null {
  const state = clinicState(clinicId, now);
  const record = state.records.find((item) => item.id === recordId);
  if (!record?.storage_path) return null;
  const key = token();
  store(now).views.set(key, {
    clinicId,
    path: record.storage_path,
    expires: now.getTime() + SIGNED_URL_SECONDS * 1000,
  });
  state.audit.push({ action: "medical_record.viewed", target: record.id, at: now.toISOString() });
  return `/api/demo/files/${key}`;
}

export function demoReadFile(key: string, now: Date): StoredFile | null {
  const ticket = store(now).views.get(key);
  if (!ticket || ticket.expires < now.getTime()) return null;
  return clinicState(ticket.clinicId, now).files.get(ticket.path) ?? null;
}
