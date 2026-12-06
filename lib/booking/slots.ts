import type { ScheduleWindow } from "@/lib/theme";

/**
 * Appointment slot maths in Philippine time (UTC+8, no daylight saving).
 * Pure functions: callers pass `now`, so they are safe in Server Actions
 * and easy to test.
 */

const MANILA_OFFSET_MIN = 8 * 60;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/** How far ahead patients can book, and the minimum notice. */
export const BOOKING_WINDOW_DAYS = 14;
export const BOOKING_LEAD_MINUTES = 60;

export type BookableDate = {
  date: string;
  weekday: string;
  label: string;
  /** The branch (or clinic) daily cap is reached: shown as "Fully booked". */
  full?: boolean;
};

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function toHHMM(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

export function isDateString(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function isTimeString(value: string): boolean {
  return TIME_PATTERN.test(value);
}

/** Day of week (0 = Sunday) for a YYYY-MM-DD calendar date. */
export function weekdayOf(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Today's Manila calendar date and minutes since Manila midnight. */
export function manilaNow(now: Date): { date: string; minutes: number } {
  const shifted = new Date(now.getTime() + MANILA_OFFSET_MIN * 60_000);
  return {
    date: shifted.toISOString().slice(0, 10),
    minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
  };
}

function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** "2026-12-07" + "09:30" -> ISO timestamp with the +08:00 offset. */
export function toManilaTimestamp(date: string, time: string): string {
  return `${date}T${time}:00+08:00`;
}

/** Manila "HH:MM" of a timestamp. */
export function manilaTimeOf(timestamp: string): string {
  const { minutes } = manilaNow(new Date(timestamp));
  return toHHMM(minutes);
}

/** Every slot start on a date, from the weekly schedule. */
export function slotsForDate(schedule: ScheduleWindow[], date: string, slotMinutes: number): string[] {
  const day = weekdayOf(date);
  const slots = new Set<number>();
  for (const window of schedule.filter((w) => w.day === day)) {
    for (let t = toMinutes(window.open); t + slotMinutes <= toMinutes(window.close); t += slotMinutes) {
      slots.add(t);
    }
  }
  return [...slots].sort((a, b) => a - b).map(toHHMM);
}

/** Open days in the booking window that still have at least one future slot. */
export function bookableDates(
  schedule: ScheduleWindow[],
  slotMinutes: number,
  now: Date,
  days = BOOKING_WINDOW_DAYS,
): BookableDate[] {
  const today = manilaNow(now).date;
  const result: BookableDate[] = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(today, i);
    if (!futureSlots(slotsForDate(schedule, date, slotMinutes), date, now).length) continue;
    const [y, m, d] = date.split("-").map(Number);
    const utc = new Date(Date.UTC(y, m - 1, d));
    result.push({
      date,
      weekday: i === 0 ? "Today" : i === 1 ? "Tomorrow" : utc.toLocaleDateString("en-PH", { weekday: "short", timeZone: "UTC" }),
      label: utc.toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "UTC" }),
    });
  }
  return result;
}

function futureSlots(slots: string[], date: string, now: Date): string[] {
  const current = manilaNow(now);
  if (date > current.date) return slots;
  if (date < current.date) return [];
  return slots.filter((slot) => toMinutes(slot) >= current.minutes + BOOKING_LEAD_MINUTES);
}

export type SlotQuery = {
  schedule: ScheduleWindow[];
  slotMinutes: number;
  date: string;
  now: Date;
  /** Existing bookings that day: Manila "HH:MM" + requested doctor name. */
  booked: { time: string; doctor: string | null }[];
  /** Requested doctor's name, or null for "any available doctor". */
  doctor: string | null;
  /** Doctors working at the branch; "any doctor" slots fill at this count x perSlot. */
  capacity: number;
  /** Patients per doctor per slot (theme slotCapacity, default 1). */
  perSlot?: number;
};

/** Slots a patient can still pick. Mirrors the capacity rule in book_public_appointment(). */
export function availableSlots(query: SlotQuery): string[] {
  const { date, now } = query;
  if (!isDateString(date)) return [];
  const today = manilaNow(now).date;
  if (date < today || date > addDays(today, BOOKING_WINDOW_DAYS - 1)) return [];

  return futureSlots(slotsForDate(query.schedule, date, query.slotMinutes), date, now).filter((slot) => {
    const atSlot = query.booked.filter((booking) => booking.time === slot);
    const perSlot = Math.max(1, query.perSlot ?? 1);
    if (query.doctor) return atSlot.filter((booking) => booking.doctor === query.doctor).length < perSlot;
    return atSlot.length < Math.max(1, query.capacity) * perSlot;
  });
}

/** "09:30" -> "9:30 AM" for slot buttons. */
export function formatSlot(hhmm: string): string {
  const minutes = toMinutes(hhmm);
  const h = Math.floor(minutes / 60);
  const suffix = h < 12 ? "AM" : "PM";
  return `${h % 12 === 0 ? 12 : h % 12}:${String(minutes % 60).padStart(2, "0")} ${suffix}`;
}

/** Active online bookings on one day, by branch and requested doctor (from get_online_booking_counts). */
export type DayCount = { branch: string | null; doctor: string | null; bookings: number };

export type DayLimits = {
  maxDailyPerBranch: number | null;
  /** Daily cap per doctor name (override or clinic default); missing/null = no cap. */
  doctorMax: (doctorName: string) => number | null;
};

/**
 * Why a day can't take another online booking, mirroring book_public_appointment():
 * "branch" when the branch (or clinic) cap is reached, "doctor" when the chosen
 * doctor's cap is reached. "Any doctor" bookings only count against the branch cap.
 */
export function dayFullReason(
  counts: DayCount[],
  limits: DayLimits,
  branch: string | null,
  doctor: string | null,
): "branch" | "doctor" | null {
  const atBranch = counts.filter((c) => branch === null || c.branch === null || c.branch === branch);
  if (limits.maxDailyPerBranch !== null && atBranch.reduce((n, c) => n + c.bookings, 0) >= limits.maxDailyPerBranch) {
    return "branch";
  }
  if (doctor) {
    const max = limits.doctorMax(doctor);
    const taken = counts.filter((c) => c.doctor === doctor).reduce((n, c) => n + c.bookings, 0);
    if (max !== null && taken >= max) return "doctor";
  }
  return null;
}
