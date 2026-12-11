import type { RecordType } from "@/types/database";

/**
 * Patient record upload rules. Pure: used by the server actions, the demo
 * store and the uploader. Bucket limits in 003_queue_and_records.sql match.
 */

export const RECORDS_BUCKET = "patient-records";
export const MAX_RECORD_BYTES = 100 * 1024 * 1024; // 100 MB, same as the bucket limit
export const DEMO_MAX_RECORD_BYTES = 10 * 1024 * 1024; // in-memory demo store
export const SIGNED_URL_SECONDS = 900; // 15 minutes

export const ALLOWED_MIME: Record<string, "pdf" | "jpg" | "png" | "webp"> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export const ACCEPT_ATTR = Object.keys(ALLOWED_MIME).join(",");

export const UPLOAD_RECORD_TYPES: { value: RecordType; label: string }[] = [
  { value: "lab_result", label: "Lab result" },
  { value: "imaging", label: "Imaging (X-ray, ultrasound, scan)" },
  { value: "prescription", label: "Prescription" },
  { value: "medical_cert", label: "Medical certificate" },
  { value: "soap_note", label: "Consult note" },
];

export const RECORD_TYPE_LABEL: Record<RecordType, string> = {
  lab_result: "Lab result",
  imaging: "Imaging",
  prescription: "Prescription",
  medical_cert: "Medical certificate",
  soap_note: "Consult note",
  lab_request: "Lab request",
};

export function isRecordType(value: unknown): value is RecordType {
  return typeof value === "string" && value in RECORD_TYPE_LABEL;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

/**
 * {clinic_id}/{patient_id}/{uuid}.{ext}. Ids only: never a patient name or
 * the original file name (RA 10173).
 */
export function buildRecordPath(clinicId: string, patientId: string, fileId: string, mime: string): string {
  const ext = ALLOWED_MIME[mime];
  if (!ext || !isUuid(clinicId) || !isUuid(patientId) || !isUuid(fileId)) {
    throw new Error("Invalid record path parts");
  }
  return `${clinicId}/${patientId}/${fileId}.${ext}`;
}

export function isRecordPathFor(path: string, clinicId: string, patientId: string): boolean {
  const [clinic, patient, file, ...rest] = path.split("/");
  if (rest.length || clinic !== clinicId || patient !== patientId || !file) return false;
  const [id, ext] = file.split(".");
  return isUuid(id) && Object.values(ALLOWED_MIME).includes(ext as "pdf");
}

export type FileCheck = { ok: true } | { ok: false; reason: UploadErrorReason };

export type UploadErrorReason =
  | "file_type"
  | "file_empty"
  | "file_too_large"
  | "over_quota"
  | "trial_ended"
  | "not_found"
  | "invalid_title"
  | "invalid_type"
  | "upload_missing"
  | "upload_failed"
  | "unknown";

export function checkFile(
  file: { size: number; type: string },
  usage: { used: number; quota: number },
  maxBytes: number = MAX_RECORD_BYTES,
): FileCheck {
  if (!(file.type in ALLOWED_MIME)) return { ok: false, reason: "file_type" };
  if (!Number.isFinite(file.size) || file.size <= 0) return { ok: false, reason: "file_empty" };
  if (file.size > maxBytes) return { ok: false, reason: "file_too_large" };
  if (usage.used + file.size > usage.quota) return { ok: false, reason: "over_quota" };
  return { ok: true };
}

export function uploadErrorMessage(reason: UploadErrorReason, maxBytes: number = MAX_RECORD_BYTES): string {
  switch (reason) {
    case "file_type":
      return "Only PDF, JPG, PNG or WebP files can be uploaded.";
    case "file_empty":
      return "That file is empty.";
    case "file_too_large":
      return `Files can be up to ${formatBytes(maxBytes)}.`;
    case "over_quota":
      return "Your clinic's record storage is full. Upgrade your package or remove old files.";
    case "trial_ended":
      return "Your free trial has ended, so new files can't be added. Contact VELTY Care to subscribe.";
    case "not_found":
      return "That patient could not be found.";
    case "invalid_title":
      return "Give the file a short title.";
    case "invalid_type":
      return "Choose what kind of record this is.";
    case "upload_missing":
    case "upload_failed":
      return "The upload did not finish. Check your connection and try again.";
    default:
      return "Something went wrong. Please try again.";
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || Number.isInteger(value) ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

/** Default title from the chosen file name: "cbc_result-2026.pdf" -> "cbc result 2026". */
export function titleFromFileName(name: string): string {
  return name
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}
