import "server-only";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";
import { getSupabasePublicEnv } from "@/lib/supabase/env";
import { manilaTimeOf } from "./slots";

/**
 * Public booking data access. Uses the anon key and the two SECURITY DEFINER
 * RPCs from 002_public_booking.sql, never the service role. When Supabase is
 * not configured, it runs in demo mode: nothing is stored.
 */

function anonClient() {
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

export async function getBookedSlots(
  clinicId: string,
  date: string,
  branch: string | null,
): Promise<{ time: string; doctor: string | null }[]> {
  const supabase = anonClient();
  if (!supabase) return demoBooked(date, branch);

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
  "consent_required",
  "clinic_not_found",
]);

export async function createBooking(input: CreateBookingInput): Promise<CreateBookingResult> {
  const supabase = anonClient();
  if (!supabase) {
    const reference = `BK-${crypto.randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase()}`;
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
