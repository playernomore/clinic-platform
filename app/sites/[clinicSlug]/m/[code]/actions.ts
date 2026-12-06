"use server";

import { formatSlot, isDateString, isTimeString, manilaNow, manilaTimeOf, toManilaTimestamp } from "@/lib/booking/slots";
import { datesForBranch, slotsFor } from "@/lib/booking/booking";
import {
  cancelByPatient,
  getManagedBooking,
  rescheduleByPatient,
  type DemoRules,
  type ManageFailure,
  type ManagedBooking,
} from "@/lib/booking/manage";
import { MANAGE_CODE_PATTERN, blockMessage } from "@/lib/booking/manage-rules";
import { clientIp } from "@/lib/security/client-ip";
import { MANAGE_RULE, takeToken } from "@/lib/security/throttle";
import { getSiteClinic } from "@/lib/site";
import { isValidSlug } from "@/lib/tenant";
import { currentTime } from "@/lib/time";

type Site = NonNullable<Awaited<ReturnType<typeof getSiteClinic>>>;

export type ManageView = {
  reference: string;
  dateLabel: string;
  timeLabel: string;
  branch: string | null;
  doctor: string;
  cancelled: boolean;
  /** Why changes are closed, in words, or null when the patient can change it. */
  blocked: string | null;
  canReschedule: boolean;
  reschedulesLeft: number;
  cutoffHours: number;
  dates: { date: string; label: string; weekday: string; full: boolean }[];
};

export type ManageActionResult<T> = { ok: true; value: T } | { ok: false; message: string; lockedOut?: boolean };

type Input = { slug: string; code: string; last4: string };

const NOT_FOUND = "This link isn't valid or has expired. Please contact the clinic to change your booking.";

function failureMessage(failure: ManageFailure, site: Site): { message: string; lockedOut?: boolean } {
  switch (failure.error) {
    case "wrong_digits":
      return {
        message: `Those digits don't match the mobile number used to book. ${failure.attemptsLeft} ${failure.attemptsLeft === 1 ? "try" : "tries"} left.`,
      };
    case "locked":
      return { message: "Too many wrong tries. This link is locked for 30 minutes.", lockedOut: true };
    case "not_allowed":
      return { message: blockMessage(failure.reason, site.theme.manageCutoffHours, site.theme.phone) };
    case "slot_taken":
      return { message: "Sorry, that time was just taken. Please pick another one." };
    case "day_full":
      return { message: "Sorry, that day is now fully booked. Please pick another day." };
    case "invalid_slot":
      return { message: "That time is not available. Please pick another one." };
    case "not_found":
      return { message: NOT_FOUND };
    default:
      return { message: "Something went wrong. Please try again or call the clinic." };
  }
}

function rulesOf(site: Site): DemoRules {
  return {
    clinicActive: site.clinic.status === "active",
    patientChanges: site.theme.patientChanges,
    cutoffHours: site.theme.manageCutoffHours,
  };
}

/** Shared checks: valid site + code + digits shape, throttle. */
async function prepare(input: Input): Promise<{ site: Site; now: Date } | { error: string }> {
  const site = typeof input.slug === "string" && isValidSlug(input.slug) ? await getSiteClinic(input.slug) : null;
  if (!site || typeof input.code !== "string" || !MANAGE_CODE_PATTERN.test(input.code)) return { error: NOT_FOUND };
  if (typeof input.last4 !== "string" || !/^\d{4}$/.test(input.last4)) {
    return { error: "Enter the last 4 digits of the mobile number you booked with." };
  }
  const now = currentTime();
  if (!takeToken("manage", await clientIp(), MANAGE_RULE, now.getTime())) {
    return { error: "Too many requests. Please wait a few minutes and try again." };
  }
  return { site, now };
}

/** Looks the booking up, and makes sure it belongs to this clinic's site. */
async function load(site: Site, input: Input, now: Date): Promise<ManageActionResult<ManagedBooking>> {
  const result = await getManagedBooking(input.code, input.last4, rulesOf(site), now);
  if (!result.ok) return { ok: false, ...failureMessage(result, site) };
  if (result.value.clinicId !== site.clinic.id) return { ok: false, message: NOT_FOUND };
  return result;
}

function selection(site: Site, booking: Pick<ManagedBooking, "branch" | "doctor">) {
  const branch = site.theme.branches.find((b) => b.name === booking.branch) ?? null;
  const doctor = site.theme.doctors.find((d) => d.name === booking.doctor) ?? null;
  return { branch, doctor };
}

function dateLabel(iso: string): string {
  const [y, m, d] = manilaNow(new Date(iso)).date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-PH", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

async function toView(site: Site, booking: ManagedBooking, now: Date): Promise<ManageView> {
  const blocked = booking.blockReason ? blockMessage(booking.blockReason, booking.cutoffHours, site.theme.phone) : null;
  const { branch } = selection(site, booking);
  const canReschedule = !booking.blockReason && booking.reschedulesLeft > 0;
  const dates = canReschedule ? (await datesForBranch(site, branch, now)).map((d) => ({ ...d, full: !!d.full })) : [];
  return {
    reference: booking.reference,
    dateLabel: dateLabel(booking.scheduledAt),
    timeLabel: formatSlot(manilaTimeOf(booking.scheduledAt)),
    branch: site.theme.branches.length > 1 ? booking.branch : null,
    doctor: booking.doctor ?? "Any available doctor",
    cancelled: booking.status === "cancelled",
    blocked,
    canReschedule,
    reschedulesLeft: booking.reschedulesLeft,
    cutoffHours: booking.cutoffHours,
    dates,
  };
}

export async function lookupBooking(input: Input): Promise<ManageActionResult<ManageView>> {
  const ready = await prepare(input);
  if ("error" in ready) return { ok: false, message: ready.error };
  const loaded = await load(ready.site, input, ready.now);
  return loaded.ok ? { ok: true, value: await toView(ready.site, loaded.value, ready.now) } : loaded;
}

export async function rescheduleSlots(input: Input & { date: string }): Promise<ManageActionResult<{ slots: string[]; full: string | null }>> {
  const ready = await prepare(input);
  if ("error" in ready) return { ok: false, message: ready.error };
  if (!isDateString(input.date)) return { ok: false, message: "Please pick a valid date." };
  const loaded = await load(ready.site, input, ready.now);
  if (!loaded.ok) return loaded;
  const { branch, doctor } = selection(ready.site, loaded.value);
  try {
    const result = await slotsFor(ready.site, branch, doctor, input.date, ready.now);
    const current = manilaNow(new Date(loaded.value.scheduledAt)).date === input.date ? manilaTimeOf(loaded.value.scheduledAt) : null;
    return {
      ok: true,
      value: {
        slots: result.slots.filter((s) => s !== current),
        full: result.full ? "This day is fully booked online. Please pick another day." : null,
      },
    };
  } catch {
    return { ok: false, message: "We couldn't load available times. Please try again." };
  }
}

export async function rescheduleBooking(
  input: Input & { date: string; time: string },
): Promise<ManageActionResult<ManageView>> {
  const ready = await prepare(input);
  if ("error" in ready) return { ok: false, message: ready.error };
  if (!isDateString(input.date) || !isTimeString(input.time)) return { ok: false, message: "Please pick a date and time." };
  const loaded = await load(ready.site, input, ready.now);
  if (!loaded.ok) return loaded;

  // The time must be one the booking page would offer right now (hours, notice, limits).
  const { branch, doctor } = selection(ready.site, loaded.value);
  const open = await slotsFor(ready.site, branch, doctor, input.date, ready.now).catch(() => null);
  if (!open?.slots.includes(input.time)) {
    return { ok: false, message: open?.full ? "Sorry, that day is now fully booked. Please pick another day." : "Sorry, that time was just taken. Please pick another one." };
  }

  const moved = await rescheduleByPatient(input.code, input.last4, toManilaTimestamp(input.date, input.time), rulesOf(ready.site), ready.now);
  if (!moved.ok) return { ok: false, ...failureMessage(moved, ready.site) };
  const reloaded = await load(ready.site, input, ready.now);
  return reloaded.ok ? { ok: true, value: await toView(ready.site, reloaded.value, ready.now) } : reloaded;
}

export async function cancelBooking(input: Input & { reason: string }): Promise<ManageActionResult<ManageView>> {
  const ready = await prepare(input);
  if ("error" in ready) return { ok: false, message: ready.error };
  const loaded = await load(ready.site, input, ready.now);
  if (!loaded.ok) return loaded;
  const reason = typeof input.reason === "string" ? input.reason.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  const cancelled = await cancelByPatient(input.code, input.last4, reason || null, rulesOf(ready.site), ready.now);
  if (!cancelled.ok) return { ok: false, ...failureMessage(cancelled, ready.site) };
  const reloaded = await load(ready.site, input, ready.now);
  return reloaded.ok ? { ok: true, value: await toView(ready.site, reloaded.value, ready.now) } : reloaded;
}
