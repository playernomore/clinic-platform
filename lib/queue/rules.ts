import type { AppointmentStatus, VisitType } from "@/types/database";

/**
 * Waiting-room queue rules. Pure, shared by the server, the demo store and the
 * board. Mirrors set_queue_status() in 003_queue_and_records.sql: keep the two
 * in sync.
 */

export const QUEUE_STATUSES: AppointmentStatus[] = [
  "scheduled",
  "waiting",
  "in_consult",
  "completed",
  "no_show",
  "cancelled",
];

export const TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  scheduled: ["waiting", "cancelled", "no_show"],
  waiting: ["in_consult", "no_show", "cancelled"],
  in_consult: ["completed", "waiting"],
  completed: ["in_consult"],
  no_show: ["waiting"],
  cancelled: ["scheduled"],
};

export function canTransition(from: AppointmentStatus, to: AppointmentStatus): boolean {
  return from === to || TRANSITIONS[from].includes(to);
}

export function isQueueStatus(value: unknown): value is AppointmentStatus {
  return typeof value === "string" && (QUEUE_STATUSES as string[]).includes(value);
}

export const STATUS_LABEL: Record<AppointmentStatus, string> = {
  scheduled: "Expected",
  waiting: "Waiting",
  in_consult: "In consult",
  completed: "Done",
  no_show: "No-show",
  cancelled: "Cancelled",
};

/** Button wording for each move, from the front desk's point of view. */
export function actionLabel(from: AppointmentStatus, to: AppointmentStatus): string {
  if (to === "waiting") return from === "in_consult" ? "Send back" : "Check in";
  if (to === "in_consult") return from === "completed" ? "Reopen" : "Call in";
  if (to === "completed") return "Complete";
  if (to === "no_show") return "No-show";
  if (to === "cancelled") return "Cancel";
  return "Restore";
}

/** The main move gets a filled button; the rest are secondary. */
export function primaryMove(status: AppointmentStatus): AppointmentStatus | null {
  return (
    { scheduled: "waiting", waiting: "in_consult", in_consult: "completed", no_show: "waiting" } as const
  )[status as "scheduled"] ?? null;
}

export type QueueItem = {
  id: string;
  queueNumber: number | null;
  status: AppointmentStatus;
  visitType: VisitType;
  scheduledAt: string;
  checkedInAt: string | null;
  consultStartedAt: string | null;
  completedAt: string | null;
  branch: string | null;
  doctor: string | null;
  hmo: string | null;
  bookingRef: string | null;
  /** Booking confirmation result for online bookings (006): SMS with the add-on, else email. */
  confirmation: "sent" | "failed" | "skipped" | null;
  /** 012: the patient cancelled or moved this visit from their link. */
  patientChange: "cancelled" | "rescheduled" | null;
  /** Optional reason the patient typed when cancelling. */
  patientCancelReason: string | null;
  /** 017: the patient checked in from the lobby QR code. */
  selfCheckedIn?: boolean;
  patient: {
    id: string;
    name: string;
    birthDate: string | null;
    sex: string | null;
    seniorPwd: boolean;
  };
};

export type QueueColumn = "scheduled" | "waiting" | "in_consult" | "done";

export function columnOf(status: AppointmentStatus): QueueColumn {
  if (status === "scheduled" || status === "waiting" || status === "in_consult") return status;
  return "done";
}

/** Waiting: by queue number. Expected: by time. In consult / done: latest first. */
export function sortQueue(items: QueueItem[], column: QueueColumn): QueueItem[] {
  const copy = [...items];
  if (column === "waiting") {
    copy.sort((a, b) => (a.queueNumber ?? 1e9) - (b.queueNumber ?? 1e9));
  } else if (column === "scheduled") {
    copy.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  } else {
    const key = (item: QueueItem) => item.completedAt ?? item.consultStartedAt ?? item.scheduledAt;
    copy.sort((a, b) => key(b).localeCompare(key(a)));
  }
  return copy;
}

/** "A-07" style ticket. Branch letter only for multi-branch clinics. */
export function ticketLabel(number: number | null, branchPrefix?: string | null): string {
  if (number == null) return "—";
  const padded = String(number).padStart(2, "0");
  return branchPrefix ? `${branchPrefix}-${padded}` : padded;
}

export const QUEUE_ERRORS: Record<string, string> = {
  invalid_transition: "That visit has already moved on. The board has been refreshed.",
  not_today: "Only today's visits can be checked in.",
  not_found: "That visit no longer exists.",
  invalid_name: "Enter the patient's full name.",
  invalid_mobile: "Enter a valid PH mobile number, like 0917 123 4567.",
  invalid_birth_date: "Check the birth date.",
  invalid_branch: "Choose a branch.",
  invalid_doctor: "Choose a doctor from the list.",
  trial_ended: "Your free trial has ended, so new visits can't be added. Contact VELTY Care to subscribe.",
};

export function queueErrorMessage(reason: string): string {
  return QUEUE_ERRORS[reason] ?? "Something went wrong. Please try again.";
}

/** Ticket prefixes for multi-branch clinics: Kapitolyo -> K, Ortigas -> O (two letters on clashes). */
export function branchPrefixes(branchNames: string[]): Record<string, string> {
  if (branchNames.length < 2) return {};
  const result: Record<string, string> = {};
  const used = new Set<string>();
  for (const name of branchNames) {
    const letters = name.replace(/[^A-Za-z]/g, "").toUpperCase() || "B";
    let prefix = letters[0];
    for (let i = 1; used.has(prefix) && i < letters.length; i += 1) prefix = letters[0] + letters[i];
    used.add(prefix);
    result[name] = prefix;
  }
  return result;
}
