/**
 * Patient portal (016): shared shapes and rules, safe for client components.
 * The portal link is /p/<16-character code>; every action also needs the last
 * 4 digits of the patient's mobile number.
 */

export const PORTAL_CODE_PATTERN = /^[A-Za-z0-9]{16}$/;
export const PORTAL_MAX_ATTEMPTS = 5;
export const PORTAL_LOCK_MINUTES = 30;
export const PAYMENT_PROOF_MAX_BYTES = 5 * 1024 * 1024;
export const PORTAL_HISTORY_DAYS = 180;

export type PortalDocumentType = "prescription" | "lab_request" | "medical_cert";
export const PORTAL_DOCUMENT_TYPES: readonly PortalDocumentType[] = ["prescription", "lab_request", "medical_cert"];

export const PORTAL_DOCUMENT_LABEL: Record<PortalDocumentType, string> = {
  prescription: "e-Prescription",
  lab_request: "Laboratory request",
  medical_cert: "Medical certificate",
};

export function isPortalDocumentType(value: string): value is PortalDocumentType {
  return (PORTAL_DOCUMENT_TYPES as readonly string[]).includes(value);
}

export type PortalDocument = { id: string; type: PortalDocumentType; createdAt: string; locked: boolean };

export type PortalVisit = {
  id: string;
  scheduledAt: string;
  branch: string | null;
  doctor: string | null;
  status: string;
  consultType: "in_person" | "teleconsult";
  /** Only while a teleconsult is still active (scheduled, waiting or in consult). */
  meetingUrl: string | null;
  isPaid: boolean;
  holdDocuments: boolean;
  paymentProofSent: boolean;
  amountDuePhp: number | null;
  documents: PortalDocument[];
};

export type PortalView = { clinicId: string; patientInitials: string; visits: PortalVisit[] };

export type PortalFailure =
  | { ok: false; error: "not_found" | "unknown" | "unpaid" | "not_allowed" }
  | { ok: false; error: "wrong_digits"; attemptsLeft: number }
  | { ok: false; error: "locked" };

export type PortalResult<T> = { ok: true; value: T } | PortalFailure;

/** Only https links with a host, like the SQL check. */
export function isMeetingUrl(value: string): boolean {
  if (value.length > 500 || /\s/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.includes(".") && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** The proof-of-payment upload's storage path: {clinic}/{appointment}/{uuid}.{ext}. */
export function paymentProofPath(clinicId: string, appointmentId: string, id: string, ext: "png" | "jpg"): string {
  return `${clinicId}/${appointmentId}/${id}.${ext}`;
}

export function isPaymentProofPathFor(path: string, clinicId: string, appointmentId: string): boolean {
  return path.startsWith(`${clinicId}/${appointmentId}/`) && !path.includes("..");
}
