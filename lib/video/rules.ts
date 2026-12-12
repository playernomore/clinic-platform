/**
 * 035: online video consultation. Shared shapes and rules, safe for client components.
 */
import type { PresenceStatus, VideoConsultStatus } from "@/types/database";

/** A doctor with no heartbeat for this long shows as offline. Mirrors video_presence_fresh(). */
export const PRESENCE_STALE_MS = 90_000;
/** How often an online doctor's browser says "still here". */
export const HEARTBEAT_MS = 30_000;
/** How often the patient's waiting room and the doctors list refresh. */
export const PATIENT_POLL_MS = 5_000;
export const DOCTORS_POLL_MS = 15_000;

export const FEE_MIN_PHP = 100;
export const FEE_MAX_PHP = 20_000;
export const ACCEPT_MIN_MINUTES = 5;
export const ACCEPT_MAX_MINUTES = 60;

/** The patient's link: /online/r/<43-character base64url token>. */
export const JOIN_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/**
 * Telemedicine consent (DOH-NPC JMC 2020-0001 §V.5.b; RA 10173). Changing the
 * wording means a new version string: each visit stores the version agreed to.
 */
export const CONSENT_VERSION = "tele-2026-12-v1";
export const CONSENT_POINTS = [
  "This is a consultation by video with a licensed physician of this clinic. The doctor may ask you to visit the clinic in person or go to a hospital if a video consultation is not enough.",
  "Video consultations have limits: the doctor cannot examine you physically, and a weak internet connection can interrupt or end the call.",
  "The call is private and is not recorded. Only the doctor's notes, any prescription and certificates, and the payment are kept in your clinic record.",
  "Your details are used only for this consultation, are shared only with this clinic, and are protected under the Data Privacy Act of 2012 (RA 10173).",
  "In an emergency, do not wait for a video call: go to the nearest hospital or call 911.",
] as const;

export const PRESENCE_LABEL: Record<PresenceStatus, string> = {
  online: "Online",
  busy: "In a call",
  offline: "Offline",
};

export const VIDEO_STATUS_LABEL: Record<VideoConsultStatus, string> = {
  pending_payment: "Waiting for payment",
  waiting: "Waiting for doctor",
  in_call: "In call",
  completed: "Done",
  expired: "Not paid",
  cancelled: "Cancelled",
  refund_due: "Refund due",
  refunded: "Refunded",
};

export const REFUND_REASON_LABEL: Record<string, string> = {
  not_accepted_in_time: "No doctor took the call in time",
  declined_by_doctor: "The doctor declined",
  clinic_unavailable: "Paid while the clinic was unavailable",
};

/** What the patient's waiting room shows. Never names, mobile or reason. */
export type PatientRoomView = {
  status: VideoConsultStatus;
  source: "on_demand" | "scheduled";
  doctorName: string | null;
  doctorPrc: string | null;
  clinicName: string;
  /** Patients ahead in this doctor's line (paid, waiting). */
  ahead: number;
  feePhp: number | null;
  needsConsent: boolean;
  acceptMinutes: number | null;
  waitingSince: string | null;
};

export type PublicVideoDoctor = {
  memberId: string;
  name: string;
  specialty: string | null;
  prcNumber: string | null;
  status: "online" | "busy";
  waiting: number;
};

export type PublicVideoInfo =
  | { available: false }
  | { available: true; feePhp: number; acceptMinutes: number; doctors: PublicVideoDoctor[] };

/** Reads public_video_doctors()' JSON defensively. */
export function parsePublicVideoInfo(raw: unknown): PublicVideoInfo {
  if (!raw || typeof raw !== "object" || !(raw as { available?: unknown }).available) return { available: false };
  const obj = raw as { fee_php?: unknown; accept_minutes?: unknown; doctors?: unknown };
  const doctors = Array.isArray(obj.doctors) ? obj.doctors : [];
  return {
    available: true,
    feePhp: Number(obj.fee_php) || 0,
    acceptMinutes: Number(obj.accept_minutes) || 15,
    doctors: doctors.flatMap((row): PublicVideoDoctor[] => {
      if (!row || typeof row !== "object") return [];
      const d = row as Record<string, unknown>;
      if (typeof d.member_id !== "string" || typeof d.name !== "string") return [];
      return [
        {
          memberId: d.member_id,
          name: d.name,
          specialty: typeof d.specialty === "string" && d.specialty ? d.specialty : null,
          prcNumber: typeof d.prc_number === "string" && d.prc_number ? d.prc_number : null,
          status: d.status === "busy" ? "busy" : "online",
          waiting: Number(d.waiting) || 0,
        },
      ];
    }),
  };
}

export function formatPeso(value: number): string {
  return `₱${value.toLocaleString("en-PH", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}
