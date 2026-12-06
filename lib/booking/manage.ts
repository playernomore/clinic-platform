import "server-only";

import { randomInt } from "node:crypto";

import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/types/database";
import {
  MANAGE_CODE_PATTERN,
  MANAGE_LOCK_MINUTES,
  MANAGE_MAX_ATTEMPTS,
  MAX_PATIENT_RESCHEDULES,
  manageBlockReason,
  type ManageBlockReason,
} from "./manage-rules";
import { manilaNow, manilaTimeOf } from "./slots";
import { anonClient, demoBookingByRef, type DemoBooking } from "./store";

/**
 * Patient cancel/reschedule link (012). With Supabase it calls the anon
 * SECURITY DEFINER RPCs, which check the code, the last 4 mobile digits and the
 * clinic's rules. In demo mode, bookings and codes live in memory.
 */

export type ManagedBooking = {
  clinicId: string;
  reference: string;
  scheduledAt: string;
  branch: string | null;
  doctor: string | null;
  status: string;
  cancelledByPatient: boolean;
  blockReason: ManageBlockReason | null;
  cutoffHours: number;
  reschedulesLeft: number;
};

export type ManageFailure =
  | { ok: false; error: "not_found" | "unknown" | "invalid_slot" | "slot_taken" | "day_full" }
  | { ok: false; error: "wrong_digits"; attemptsLeft: number }
  | { ok: false; error: "locked" }
  | { ok: false; error: "not_allowed"; reason: ManageBlockReason };

export type ManageResult<T> = { ok: true; value: T } | ManageFailure;

/** Theme rules the demo store needs (the database reads them itself). */
export type DemoRules = { clinicActive: boolean; patientChanges: boolean; cutoffHours: number };

// ---------- demo store ----------

type DemoCode = { clinicId: string; reference: string; failed: number; lockedUntil: number };
const CODES_KEY = "__clinicSuiteDemoManageCodes";
const codeStore = globalThis as unknown as Record<string, Map<string, DemoCode> | undefined>;
function demoCodes(): Map<string, DemoCode> {
  return (codeStore[CODES_KEY] ??= new Map());
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
function newCode(): string {
  return Array.from({ length: 16 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
}

function demoVerify(code: string, last4: string, now: Date): ManageResult<DemoBooking> {
  const entry = MANAGE_CODE_PATTERN.test(code) ? demoCodes().get(code) : undefined;
  const booking = entry ? demoBookingByRef(entry.clinicId, entry.reference) : null;
  if (!entry || !booking) return { ok: false, error: "not_found" };
  if (entry.lockedUntil > now.getTime()) return { ok: false, error: "locked" };
  if (!/^\d{4}$/.test(last4) || booking.mobileLast4 !== last4) {
    entry.failed += 1;
    if (entry.failed >= MANAGE_MAX_ATTEMPTS) {
      entry.failed = 0;
      entry.lockedUntil = now.getTime() + MANAGE_LOCK_MINUTES * 60_000;
      return { ok: false, error: "locked" };
    }
    return { ok: false, error: "wrong_digits", attemptsLeft: MANAGE_MAX_ATTEMPTS - entry.failed };
  }
  entry.failed = 0;
  entry.lockedUntil = 0;
  return { ok: true, value: booking };
}

function demoView(b: DemoBooking, rules: DemoRules, now: Date): ManagedBooking {
  const status = b.cancelled ? "cancelled" : "scheduled";
  return {
    clinicId: b.clinicId,
    reference: b.reference,
    scheduledAt: b.scheduledAt,
    branch: b.branch,
    doctor: b.doctor,
    status,
    cancelledByPatient: b.cancelled,
    blockReason: manageBlockReason({ ...rules, status, scheduledAt: b.scheduledAt }, now),
    cutoffHours: rules.cutoffHours,
    reschedulesLeft: Math.max(MAX_PATIENT_RESCHEDULES - b.rescheduleCount, 0),
  };
}

// ---------- database ----------

type RpcJson = Record<string, Json | undefined>;

function failure(row: RpcJson | null): ManageFailure {
  const error = typeof row?.error === "string" ? row.error : "unknown";
  if (error === "wrong_digits") return { ok: false, error, attemptsLeft: Number(row?.attempts_left ?? 0) };
  if (error === "locked") return { ok: false, error };
  if (error === "not_allowed") return { ok: false, error, reason: (row?.reason as ManageBlockReason) ?? "not_scheduled" };
  if (["not_found", "invalid_slot", "slot_taken", "day_full"].includes(error)) {
    return { ok: false, error: error as "not_found" };
  }
  return { ok: false, error: "unknown" };
}

function asRow(data: unknown): RpcJson | null {
  return data && typeof data === "object" && !Array.isArray(data) ? (data as RpcJson) : null;
}

// ---------- API ----------

/** Right after a booking: the patient's link code, or null if it can't be issued. */
export async function issueBookingCode(clinicId: string, reference: string, mobile: string, now: Date): Promise<string | null> {
  const supabase = anonClient();
  if (!supabase) {
    const booking = demoBookingByRef(clinicId, reference);
    const issued = [...demoCodes().values()].some((c) => c.clinicId === clinicId && c.reference === reference);
    if (!booking || issued || booking.mobileLast4 !== mobile.replace(/\D/g, "").slice(-4)) return null;
    if (now.getTime() - booking.createdAt > 15 * 60_000) return null;
    const code = newCode();
    demoCodes().set(code, { clinicId, reference, failed: 0, lockedUntil: 0 });
    if (demoCodes().size > 5000) demoCodes().delete(demoCodes().keys().next().value!);
    return code;
  }
  const { data, error } = await supabase.rpc("issue_manage_token", {
    p_clinic_id: clinicId,
    p_booking_ref: reference,
    p_mobile: mobile,
  });
  if (error || !data) {
    console.error("issue_manage_token failed:", error?.message ?? "no code");
    return null;
  }
  return data;
}

/** A fresh code for the day-before reminder (service role, used by the cron job). */
export async function issueReminderCode(appointmentId: string): Promise<string | null> {
  const { data, error } = await createAdminClient().rpc("issue_reminder_manage_token", { p_appointment_id: appointmentId });
  if (error || !data) {
    console.error("issue_reminder_manage_token failed:", error?.message ?? "no code");
    return null;
  }
  return data;
}

export async function getManagedBooking(
  code: string,
  last4: string,
  rules: DemoRules,
  now: Date,
): Promise<ManageResult<ManagedBooking>> {
  const supabase = anonClient();
  if (!supabase) {
    const checked = demoVerify(code, last4, now);
    return checked.ok ? { ok: true, value: demoView(checked.value, rules, now) } : checked;
  }
  const { data, error } = await supabase.rpc("get_managed_booking", { p_code: code, p_last4: last4 });
  const row = asRow(data);
  if (error || !row) {
    console.error("get_managed_booking failed:", error?.message ?? "empty");
    return { ok: false, error: "unknown" };
  }
  if (row.error) return failure(row);
  return {
    ok: true,
    value: {
      clinicId: String(row.clinic_id),
      reference: String(row.booking_ref),
      scheduledAt: String(row.scheduled_at),
      branch: typeof row.branch_name === "string" ? row.branch_name : null,
      doctor: typeof row.requested_doctor === "string" ? row.requested_doctor : null,
      status: String(row.status),
      cancelledByPatient: row.cancelled_by_patient === true,
      blockReason: typeof row.block_reason === "string" ? (row.block_reason as ManageBlockReason) : null,
      cutoffHours: Number(row.cutoff_hours ?? 2),
      reschedulesLeft: Number(row.reschedules_left ?? 0),
    },
  };
}

export async function cancelByPatient(
  code: string,
  last4: string,
  reason: string | null,
  rules: DemoRules,
  now: Date,
): Promise<ManageResult<null>> {
  const supabase = anonClient();
  if (!supabase) {
    const checked = demoVerify(code, last4, now);
    if (!checked.ok) return checked;
    const block = demoView(checked.value, rules, now).blockReason;
    if (block) return { ok: false, error: "not_allowed", reason: block };
    checked.value.cancelled = true;
    return { ok: true, value: null };
  }
  const { data, error } = await supabase.rpc("cancel_booking_by_patient", { p_code: code, p_last4: last4, p_reason: reason });
  const row = asRow(data);
  if (error || !row) {
    console.error("cancel_booking_by_patient failed:", error?.message ?? "empty");
    return { ok: false, error: "unknown" };
  }
  return row.ok === true ? { ok: true, value: null } : failure(row);
}

export async function rescheduleByPatient(
  code: string,
  last4: string,
  newAt: string,
  rules: DemoRules,
  now: Date,
): Promise<ManageResult<null>> {
  const supabase = anonClient();
  if (!supabase) {
    const checked = demoVerify(code, last4, now);
    if (!checked.ok) return checked;
    const booking = checked.value;
    const block = demoView(booking, rules, now).blockReason;
    if (block) return { ok: false, error: "not_allowed", reason: block };
    if (booking.rescheduleCount >= MAX_PATIENT_RESCHEDULES) return { ok: false, error: "not_allowed", reason: "reschedule_limit" };
    const at = new Date(newAt);
    if (at.getTime() <= now.getTime() || at.toISOString() === booking.scheduledAt) return { ok: false, error: "invalid_slot" };
    booking.scheduledAt = at.toISOString();
    booking.date = manilaNow(at).date;
    booking.time = manilaTimeOf(newAt);
    booking.rescheduleCount += 1;
    return { ok: true, value: null };
  }
  const { data, error } = await supabase.rpc("reschedule_booking_by_patient", { p_code: code, p_last4: last4, p_new_at: newAt });
  const row = asRow(data);
  if (error || !row) {
    console.error("reschedule_booking_by_patient failed:", error?.message ?? "empty");
    return { ok: false, error: "unknown" };
  }
  return row.ok === true ? { ok: true, value: null } : failure(row);
}
