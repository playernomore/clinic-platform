import "server-only";

import type { AppointmentRow, Json } from "@/types/database";
import { anonClient } from "@/lib/booking/store";
import { demoAppointmentsToday, demoLogAudit, demoSetStatus, demoAddWalkIn } from "@/lib/demo/staff-store";
import { getManilaDayRange } from "@/lib/time";

/**
 * QR arrival check-in (017). With Supabase it calls the anon RPCs
 * public_check_in() and public_queue_board(); the caller runs the Turnstile
 * check and the per-IP throttle first. Demo mode uses the in-memory queue.
 */

export const SELF_WALK_IN_DAILY_LIMIT = 150;

export type CheckInResult =
  | {
      ok: true;
      result: "checked_in" | "already_in" | "walk_in";
      status: string;
      queueNumber: number | null;
      branch: string | null;
      doctor: string | null;
      ahead: number;
    }
  | { ok: false; error: "not_found" | "invalid_input" | "clinic_unavailable" | "walk_ins_off" | "walk_in_limit" | "unknown" };

export type CheckInInput = {
  clinicId: string;
  fullName: string;
  mobile: string;
  branch: string | null;
  walkIn: boolean;
};

export function normalizeMobile(value: string): string | null {
  let digits = value.replace(/\D/g, "");
  if (/^639\d{9}$/.test(digits)) digits = `0${digits.slice(2)}`;
  return /^09\d{9}$/.test(digits) ? digits : null;
}

export function normalizeName(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

const sameName = (a: string, b: string) => normalizeName(a).toLowerCase() === normalizeName(b).toLowerCase();

function demoTicket(appointments: AppointmentRow[], appt: AppointmentRow, result: "checked_in" | "already_in" | "walk_in"): CheckInResult {
  return {
    ok: true,
    result,
    status: appt.status,
    queueNumber: appt.queue_number,
    branch: appt.branch_name,
    doctor: appt.requested_doctor,
    ahead: appointments.filter(
      (o) =>
        o.status === "waiting" &&
        (o.branch_name ?? "") === (appt.branch_name ?? "") &&
        o.queue_number != null &&
        appt.queue_number != null &&
        o.queue_number < appt.queue_number,
    ).length,
  };
}

function demoCheckIn(input: CheckInInput & { selfWalkIns: boolean; branchNames: string[] }, now: Date): CheckInResult {
  const mobile = normalizeMobile(input.mobile);
  const name = normalizeName(input.fullName);
  if (!mobile || name.length < 2 || name.length > 120) return { ok: false, error: "invalid_input" };
  const today = () => demoAppointmentsToday(input.clinicId, now);
  const { appointments, patients } = today();
  const mine = appointments
    .filter((a) => ["scheduled", "waiting", "in_consult"].includes(a.status))
    .filter((a) => {
      const p = patients.get(a.patient_id);
      return p?.mobile_number === mobile && sameName(p.full_name, name);
    })
    .sort((a, b) => Number(b.status === "scheduled") - Number(a.status === "scheduled") || a.scheduled_at.localeCompare(b.scheduled_at));
  const found = mine[0];
  if (found) {
    if (found.status !== "scheduled") return demoTicket(appointments, found, "already_in");
    const moved = demoSetStatus(input.clinicId, found.id, "waiting", now);
    moved.self_checked_in = true;
    demoLogAudit(input.clinicId, "queue.self_check_in", "appointments", moved.id, { patient_id: moved.patient_id }, now);
    return demoTicket(today().appointments, moved, "checked_in");
  }
  if (!input.walkIn) return { ok: false, error: "not_found" };
  if (!input.selfWalkIns) return { ok: false, error: "walk_ins_off" };

  const dayStart = getManilaDayRange(now).start;
  const selfWalkIns = appointments.filter((a) => a.visit_type === "walk_in" && a.self_checked_in && a.created_at >= dayStart);
  if (
    selfWalkIns.length >= SELF_WALK_IN_DAILY_LIMIT ||
    selfWalkIns.some((a) => patients.get(a.patient_id)?.mobile_number === mobile)
  ) {
    return { ok: false, error: "walk_in_limit" };
  }
  const branch = input.branch && input.branchNames.includes(input.branch) ? input.branch : null;
  const appt = demoAddWalkIn(input.clinicId, { fullName: name, mobile, birthDate: null, branch, doctor: null, hmo: null }, now);
  appt.self_checked_in = true;
  demoLogAudit(input.clinicId, "queue.self_walk_in", "appointments", appt.id, { patient_id: appt.patient_id }, now);
  return demoTicket(today().appointments, appt, "walk_in");
}

function str(value: Json | undefined): string | null {
  return typeof value === "string" ? value : null;
}

export async function selfCheckIn(
  input: CheckInInput & { selfWalkIns: boolean; branchNames: string[] },
  now: Date,
): Promise<CheckInResult> {
  const supabase = anonClient();
  if (!supabase) return demoCheckIn(input, now);
  const { data, error } = await supabase.rpc("public_check_in", {
    p_clinic_id: input.clinicId,
    p_full_name: input.fullName,
    p_mobile: input.mobile,
    p_branch: input.branch,
    p_walk_in: input.walkIn,
  });
  const row = data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, Json | undefined>) : null;
  if (error || !row) {
    console.error("public_check_in failed:", error?.message ?? "empty");
    return { ok: false, error: "unknown" };
  }
  if (typeof row.error === "string") {
    const known = ["not_found", "invalid_input", "clinic_unavailable", "walk_ins_off", "walk_in_limit"] as const;
    const value = known.find((code) => code === row.error);
    return { ok: false, error: value ?? "unknown" };
  }
  const result = row.result === "walk_in" || row.result === "already_in" ? row.result : "checked_in";
  return {
    ok: true,
    result,
    status: String(row.status ?? "waiting"),
    queueNumber: row.queue_number == null ? null : Number(row.queue_number),
    branch: str(row.branch_name),
    doctor: str(row.doctor),
    ahead: Number(row.ahead ?? 0),
  };
}

export type QueueBoard = { nowServing: number | null; waiting: number };

export async function queueBoard(clinicId: string, branch: string | null, now: Date): Promise<QueueBoard | null> {
  const supabase = anonClient();
  if (!supabase) {
    const { appointments } = demoAppointmentsToday(clinicId, now);
    const here = appointments.filter((a) => (a.branch_name ?? "") === (branch ?? ""));
    const serving = here
      .filter((a) => a.status === "in_consult")
      .sort((a, b) => (b.consult_started_at ?? "").localeCompare(a.consult_started_at ?? ""))[0];
    return { nowServing: serving?.queue_number ?? null, waiting: here.filter((a) => a.status === "waiting").length };
  }
  const { data, error } = await supabase.rpc("public_queue_board", { p_clinic_id: clinicId, p_branch: branch });
  const row = data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, Json | undefined>) : null;
  if (error || !row) return null;
  return { nowServing: row.now_serving == null ? null : Number(row.now_serving), waiting: Number(row.waiting ?? 0) };
}
