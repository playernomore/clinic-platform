import { formatBytes } from "@/lib/records/rules";

/**
 * Staff chat & file sharing rules (027). Pure: used by the data layer, the
 * demo store and the browser. Bucket limits in 027_staff_chat.sql match.
 */

export const CHAT_BUCKET = "staff-files";
export const MAX_CHAT_FILE_BYTES = 25 * 1024 * 1024; // 25 MB, same as the bucket limit
export const DEMO_MAX_CHAT_FILE_BYTES = 10 * 1024 * 1024; // in-memory demo store
export const MAX_CHAT_BODY = 4000;
export const CHAT_PAGE_SIZE = 50;

export const CHAT_MIME: Record<string, "pdf" | "jpg" | "png" | "webp" | "doc" | "docx" | "xls" | "xlsx"> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
};

export const CHAT_ACCEPT_ATTR = [...Object.keys(CHAT_MIME), ".doc", ".docx", ".xls", ".xlsx"].join(",");

/** PDFs and images can also be filed into a patient's chart (patient-records takes only these). */
export const CHART_MIME = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);

export function isImageMime(mime: string | null | undefined): boolean {
  return !!mime && mime.startsWith("image/");
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** {clinic_id}/chat/{uuid}.{ext}. Ids only: the original file name is kept in the database (RA 10173). */
export function buildChatPath(clinicId: string, fileId: string, mime: string): string {
  const ext = CHAT_MIME[mime];
  if (!ext || !UUID.test(clinicId) || !UUID.test(fileId)) throw new Error("Invalid chat file path parts");
  return `${clinicId}/chat/${fileId}.${ext}`;
}

export function isChatPathFor(path: string, clinicId: string): boolean {
  const [clinic, folder, file, ...rest] = path.split("/");
  if (rest.length || clinic !== clinicId || folder !== "chat" || !file) return false;
  const [id, ext, ...more] = file.split(".");
  return !more.length && UUID.test(id) && Object.values(CHAT_MIME).includes(ext as "pdf");
}

export type ChatFileError =
  | "file_type"
  | "file_empty"
  | "file_too_large"
  | "over_quota"
  | "trial_ended"
  | "upload_failed"
  | "upload_missing"
  | "unknown";

/**
 * Old Office files often arrive with an empty type in some browsers; the
 * extension decides then.
 */
export function chatMimeOf(file: { type: string; name: string }): string {
  if (file.type in CHAT_MIME) return file.type;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const match = Object.entries(CHAT_MIME).find(([, value]) => value === ext);
  return match?.[0] ?? file.type;
}

export function checkChatFile(
  file: { size: number; type: string },
  usage: { used: number; quota: number },
  maxBytes: number = MAX_CHAT_FILE_BYTES,
): { ok: true } | { ok: false; reason: ChatFileError } {
  if (!(file.type in CHAT_MIME)) return { ok: false, reason: "file_type" };
  if (!Number.isFinite(file.size) || file.size <= 0) return { ok: false, reason: "file_empty" };
  if (file.size > maxBytes) return { ok: false, reason: "file_too_large" };
  if (usage.used + file.size > usage.quota) return { ok: false, reason: "over_quota" };
  return { ok: true };
}

export function chatFileErrorMessage(reason: ChatFileError, maxBytes: number = MAX_CHAT_FILE_BYTES): string {
  switch (reason) {
    case "file_type":
      return "You can share PDFs, images (JPG, PNG, WebP), Word and Excel files.";
    case "file_empty":
      return "That file is empty.";
    case "file_too_large":
      return `Files can be up to ${formatBytes(maxBytes)}.`;
    case "over_quota":
      return "Your clinic's storage is full. Remove old files or add storage.";
    case "trial_ended":
      return "Your free trial has ended, so new files can't be shared. Messages still work.";
    case "upload_failed":
    case "upload_missing":
      return "The upload did not finish. Check your connection and try again.";
    default:
      return "Something went wrong. Please try again.";
  }
}

/** Clean file name for display and downloads: no slashes or control characters, at most 200 characters. */
export function cleanFileName(name: string): string {
  const cleaned = name.replace(/[\/\\\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
  return cleaned || "file";
}

/** "dr.reyes@demo.clinic.test" -> "dr.reyes"; printed names stay as they are. */
export function personLabel(name: string): string {
  const at = name.indexOf("@");
  return at > 0 ? name.slice(0, at) : name;
}

export function initials(name: string): string {
  const label = personLabel(name).replace(/^(dra?\.|dr)\s*/i, "");
  const parts = label.split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "")).toUpperCase();
}

export const ROLE_LABEL = { owner: "Owner", doctor: "Doctor", secretary: "Front desk" } as const;
