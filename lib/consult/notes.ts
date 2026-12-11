import type { RecordType } from "@/types/database";

/**
 * Written clinical notes (consult view). Pure: shared by the server actions,
 * the demo store, the export and the Drive backup. Notes are stored as plain
 * text in medical_records.clinical_notes so they read the same everywhere.
 */

export type NoteType = Extract<RecordType, "soap_note" | "prescription" | "medical_cert" | "lab_request">;

export const NOTE_TYPES: { value: NoteType; label: string; title: string }[] = [
  { value: "soap_note", label: "Consult note (SOAP)", title: "Consult note" },
  { value: "prescription", label: "Prescription", title: "Prescription" },
  { value: "lab_request", label: "Lab request", title: "Laboratory request" },
  { value: "medical_cert", label: "Medical certificate", title: "Medical certificate" },
];

/** Documents with a printable letterhead PDF (and, later, the patient portal). */
export const DOCUMENT_TYPES: NoteType[] = ["prescription", "lab_request", "medical_cert"];
export const MAX_REST_DAYS = 365;

export const MAX_NOTE_CHARS = 20000;
export const MAX_SECTION_CHARS = 5000;

export function isNoteType(value: unknown): value is NoteType {
  return value === "soap_note" || value === "prescription" || value === "medical_cert" || value === "lab_request";
}

export type SoapNote = {
  subjective: string;
  objective: string;
  assessment: string;
  plan: string;
};

export const SOAP_SECTIONS: { key: keyof SoapNote; label: string; hint: string }[] = [
  { key: "subjective", label: "Subjective", hint: "Chief complaint and history in the patient's words" },
  { key: "objective", label: "Objective", hint: "Vital signs, exam findings, results" },
  { key: "assessment", label: "Assessment", hint: "Diagnosis or impression" },
  { key: "plan", label: "Plan", hint: "Treatment, medicines, advice, follow-up" },
];

function clean(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(/[^\S\n]+$/gm, "").trim();
}

/** "Subjective:\n…\n\nObjective:\n…" — empty sections are left out. */
export function formatSoap(note: SoapNote): string {
  return SOAP_SECTIONS.map(({ key, label }) => {
    const body = clean(note[key] ?? "");
    return body ? `${label}:\n${body}` : null;
  })
    .filter(Boolean)
    .join("\n\n");
}

export type NoteInput =
  | { type: "soap_note"; soap: SoapNote; title?: string }
  | { type: "prescription" | "lab_request"; body: string; title?: string }
  | { type: "medical_cert"; body: string; title?: string; restDays?: number | null };

export type NoteError = "empty" | "too_long" | "invalid_type" | "invalid_title" | "invalid_rest_days";

/** Validates a note from the form and returns the title + text to store. */
export function buildNote(
  input: NoteInput,
): { ok: true; title: string; text: string; restDays: number | null } | { ok: false; reason: NoteError } {
  if (!isNoteType(input.type)) return { ok: false, reason: "invalid_type" };
  let text: string;
  if (input.type === "soap_note") {
    const soap = input.soap ?? ({} as SoapNote);
    for (const { key } of SOAP_SECTIONS) {
      if (typeof soap[key] !== "string" && soap[key] != null) return { ok: false, reason: "invalid_type" };
      if ((soap[key] ?? "").length > MAX_SECTION_CHARS) return { ok: false, reason: "too_long" };
    }
    text = formatSoap({
      subjective: soap.subjective ?? "",
      objective: soap.objective ?? "",
      assessment: soap.assessment ?? "",
      plan: soap.plan ?? "",
    });
  } else {
    text = clean(String(input.body ?? ""));
  }
  if (!text) return { ok: false, reason: "empty" };
  if (text.length > MAX_NOTE_CHARS) return { ok: false, reason: "too_long" };

  const fallback = NOTE_TYPES.find((item) => item.value === input.type)!.title;
  const title = String(input.title ?? "").replace(/\s+/g, " ").trim() || fallback;
  if (title.length > 160) return { ok: false, reason: "invalid_title" };

  let restDays: number | null = null;
  if (input.type === "medical_cert" && input.restDays != null && String(input.restDays) !== "") {
    restDays = Number(input.restDays);
    if (!Number.isInteger(restDays) || restDays < 0 || restDays > MAX_REST_DAYS) return { ok: false, reason: "invalid_rest_days" };
  }
  return { ok: true, title, text, restDays };
}

export function noteErrorMessage(reason: string): string {
  switch (reason) {
    case "empty":
      return "Write something before saving.";
    case "too_long":
      return "That note is too long. Split it into two notes.";
    case "invalid_title":
      return "Keep the title under 160 characters.";
    case "invalid_rest_days":
      return "Rest days must be a whole number from 0 to 365.";
    case "forbidden":
      return "Only doctors and the clinic owner can write clinical notes.";
    case "invalid_status":
      return "Notes can be written once the patient has checked in.";
    case "not_found":
      return "That visit could not be found.";
    case "trial_ended":
      return "Your free trial has ended, so new notes can't be saved. Contact VELTY Care to subscribe.";
    default:
      return "The note was not saved. Please try again.";
  }
}

/** Owners and doctors may read and write clinical notes and export charts. */
export function isClinician(role: string): boolean {
  return role === "owner" || role === "doctor";
}
