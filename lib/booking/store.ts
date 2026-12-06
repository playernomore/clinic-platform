import "server-only";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";
import { getSupabasePublicEnv } from "@/lib/supabase/env";
import { manilaNow, manilaTimeOf, type DayCount } from "./slots";

/**
 * Public booking data access. Uses the anon key and the two SECURITY DEFINER
 * RPCs from 002_public_booking.sql, never the service role. When Supabase is
 * not configured, it runs in demo mode: nothing is stored.
 */

export function anonClient() {
  const env = getSupabasePublicEnv();
  if (!env) return null;
  return createSupabaseClient<Database>(env.url, env.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function isDemoBooking(): boolean {
  return getSupabasePublicEnv() === null;
}

/** A few deterministic "taken" slots so the demo calendar looks lived-in. */
function demoBooked(date: string, branch: string | null): { time: string; doctor: string | null }[] {
  let seed = 0;
  for (const char of `${date}:${branch ?? ""}`) seed = (seed * 31 + char.charCodeAt(0)) >>> 0;
  const times = ["09:00", "09:30", "10:00", "10:20", "11:00", "14:00", "15:00", "16:00"];
  return times.filter((_, i) => (seed >> i) & 1 && i % 2 === 0).map((time) => ({ time, doctor: null }));
}

/**
 * Demo mode stores nothing in a database, but bookings made on the demo site are
 * remembered in memory (per server instance) so slot and daily limits can be shown.
 */
export type DemoBooking = {
  clinicId: string;
  reference: string;
  /** Last 4 digits only, for the demo cancel/reschedule check. */
  mobileLast4: string;
  scheduledAt: string;
  date: string;
  time: string;
  branch: string | null;
  doctor: string | null;
  createdAt: number;
  cancelled: boolean;
  rescheduleCount: number;
};
const DEMO_KEY = "__clinicSuiteDemoPublicBookings";
const demoStore = globalThis as unknown as Record<string, DemoBooking[] | undefined>;
function allDemoBookings(): DemoBooking[] {
  return (demoStore[DEMO_KEY] ??= []);
}
/** Active demo bookings (cancelled ones free their place). */
function demoBookings(): DemoBooking[] {
  return allDemoBookings().filter((b) => !b.cancelled);
}
/** The live demo booking record, for the demo cancel/reschedule flow. */
export function demoBookingByRef(clinicId: string, reference: string): DemoBooking | null {
  return allDemoBookings().find((b) => b.clinicId === clinicId && b.reference === reference) ?? null;
}

function demoFor(clinicId: string, date: string, branch: string | null) {
  return [
    ...demoBooked(date, branch),
    ...demoBookings()
      .filter((b) => b.clinicId === clinicId && b.date === date && (branch === null || b.branch === null || b.branch === branch))
      .map((b) => ({ time: b.time, doctor: b.doctor })),
  ];
}

/** Active online bookings per day (YYYY-MM-DD) for the daily limits. Counts only. */
export async function getOnlineCounts(
  clinicId: string,
  from: string,
  to: string,
): Promise<Map<string, DayCount[]>> {
  const byDay = new Map<string, DayCount[]>();
  const add = (day: string, row: DayCount) => byDay.set(day, [...(byDay.get(day) ?? []), row]);
  const supabase = anonClient();
  if (!supabase) {
    for (let d = from; d <= to; d = nextDay(d)) {
      for (const b of demoBooked(d, null)) add(d, { branch: null, doctor: b.doctor, bookings: 1 });
    }
    for (const b of demoBookings()) {
      if (b.clinicId === clinicId && b.date >= from && b.date <= to) add(b.date, { branch: b.branch, doctor: b.doctor, bookings: 1 });
    }
    return byDay;
  }
  const { data, error } = await supabase.rpc("get_online_booking_counts", { p_clinic_id: clinicId, p_from: from, p_to: to });
  if (error) throw new Error(`get_online_booking_counts failed: ${error.message}`);
  for (const row of data ?? []) add(row.day, { branch: row.branch_name, doctor: row.requested_doctor, bookings: row.bookings });
  return byDay;
}

function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export async function getBookedSlots(
  clinicId: string,
  date: string,
  branch: string | null,
): Promise<{ time: string; doctor: string | null }[]> {
  const supabase = anonClient();
  if (!supabase) return demoFor(clinicId, date, branch);

  const { data, error } = await supabase.rpc("get_booked_slots", {
    p_clinic_id: clinicId,
    p_date: date,
    p_branch: branch,
  });
  if (error) throw new Error(`get_booked_slots failed: ${error.message}`);
  return (data ?? []).map((row) => ({ time: manilaTimeOf(row.scheduled_at), doctor: row.requested_doctor }));
}

export type CreateBookingInput = {
  clinicId: string;
  fullName: string;
  mobile: string;
  birthDate: string | null;
  scheduledAt: string;
  branch: string | null;
  doctor: string | null;
  hmo: string | null;
};

export type CreateBookingResult =
  | { ok: true; reference: string; demo: boolean }
  | { ok: false; reason: string };

const KNOWN_REASONS = new Set([
  "slot_taken",
  "too_many_bookings",
  "invalid_slot",
  "invalid_mobile",
  "invalid_name",
  "invalid_birth_date",
  "invalid_branch",
  "invalid_doctor",
  "invalid_hmo",
  "day_full",
  "consent_required",
  "clinic_not_found",
]);

export async function createBooking(input: CreateBookingInput): Promise<CreateBookingResult> {
  const supabase = anonClient();
  if (!supabase) {
    const reference = `BK-${crypto.randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase()}`;
    const at = new Date(input.scheduledAt);
    const list = allDemoBookings();
    list.push({
      clinicId: input.clinicId,
      reference,
      mobileLast4: input.mobile.replace(/\D/g, "").slice(-4),
      scheduledAt: at.toISOString(),
      date: manilaNow(at).date,
      time: manilaTimeOf(input.scheduledAt),
      branch: input.branch,
      doctor: input.doctor,
      createdAt: Date.now(),
      cancelled: false,
      rescheduleCount: 0,
    });
    if (list.length > 5000) list.splice(0, list.length - 5000);
    return { ok: true, reference, demo: true };
  }

  const { data, error } = await supabase.rpc("book_public_appointment", {
    p_clinic_id: input.clinicId,
    p_full_name: input.fullName,
    p_mobile: input.mobile,
    p_scheduled_at: input.scheduledAt,
    p_consent: true,
    p_birth_date: input.birthDate,
    p_branch: input.branch,
    p_doctor: input.doctor,
    p_hmo: input.hmo,
  });

  if (error || !data) {
    const reason = error && KNOWN_REASONS.has(error.message) ? error.message : "unknown";
    // Never log patient details, only the failure reason.
    console.error("book_public_appointment failed:", error?.message ?? "no reference returned");
    return { ok: false, reason };
  }
  return { ok: true, reference: data, demo: false };
}
