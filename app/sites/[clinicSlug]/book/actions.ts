"use server";

import { slotsFor, resolveSelection } from "@/lib/booking/booking";
import { formatSlot, isDateString, isTimeString, manilaNow, toManilaTimestamp } from "@/lib/booking/slots";
import { createBooking } from "@/lib/booking/store";
import {
  normalizeName,
  normalizePhMobile,
  validateBirthDate,
  validateFullName,
  type BookingFieldErrors,
} from "@/lib/booking/validate";
import { getSiteClinic } from "@/lib/site";
import { isValidSlug } from "@/lib/tenant";
import { currentTime } from "@/lib/time";

export type SlotsResult = { ok: true; slots: string[] } | { ok: false; message: string };

export type BookingState =
  | { status: "idle" }
  | { status: "error"; message: string; fieldErrors: BookingFieldErrors }
  | {
      status: "success";
      reference: string;
      demo: boolean;
      summary: { date: string; time: string; branch: string | null; doctor: string | null };
    };

async function findSite(slug: unknown) {
  return typeof slug === "string" && isValidSlug(slug) ? getSiteClinic(slug) : null;
}

/** Open time slots for one day. Re-derived on the server; the browser only sends ids. */
export async function getAvailableSlots(input: {
  slug: string;
  branchId: string | null;
  doctorId: string | null;
  date: string;
}): Promise<SlotsResult> {
  const site = await findSite(input.slug);
  if (!site || !isDateString(input.date)) return { ok: false, message: "Please pick a valid date." };

  const { branch, doctor, valid } = resolveSelection(site, input.branchId, input.doctorId);
  if (!valid) return { ok: false, message: "Please pick a branch and doctor first." };

  try {
    return { ok: true, slots: await slotsFor(site, branch, doctor, input.date, currentTime()) };
  } catch {
    return { ok: false, message: "We couldn't load available times. Please try again." };
  }
}

const REASON_MESSAGES: Record<string, string> = {
  slot_taken: "Sorry, that time was just taken. Please pick another slot.",
  too_many_bookings: "This mobile number already has 3 upcoming bookings. Please call the clinic to book more.",
  invalid_slot: "That time is no longer available. Please pick another slot.",
  invalid_mobile: "Please enter a valid Philippine mobile number.",
};

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export async function submitBooking(_prev: BookingState, formData: FormData): Promise<BookingState> {
  const site = await findSite(formData.get("slug"));
  if (!site) return { status: "error", message: "This clinic is not available.", fieldErrors: {} };

  const now = currentTime();
  const fullName = normalizeName(field(formData, "fullName"));
  const mobile = normalizePhMobile(field(formData, "mobile"));
  const birthDate = field(formData, "birthDate");
  const date = field(formData, "date");
  const time = field(formData, "time");
  const hmoInput = field(formData, "hmo");
  const consent = formData.get("consent") === "on";

  const fieldErrors: BookingFieldErrors = {};
  const nameError = validateFullName(fullName);
  if (nameError) fieldErrors.fullName = nameError;
  if (!mobile) fieldErrors.mobile = "Enter a mobile number like 0917 123 4567.";
  const birthError = validateBirthDate(birthDate, manilaNow(now).date);
  if (birthError) fieldErrors.birthDate = birthError;
  if (!consent) fieldErrors.consent = "Please agree so we can schedule your visit.";
  if (!isDateString(date) || !isTimeString(time)) fieldErrors.slot = "Please pick a date and time.";
  if (Object.keys(fieldErrors).length) {
    return { status: "error", message: "Please check the highlighted fields.", fieldErrors };
  }

  const { branch, doctor, valid } = resolveSelection(site, field(formData, "branchId"), field(formData, "doctorId"));
  if (!valid) return { status: "error", message: "Please pick a branch and doctor.", fieldErrors: {} };

  // Re-check the slot is still open right before booking.
  const open = await slotsFor(site, branch, doctor, date, now).catch(() => null);
  if (!open?.includes(time)) {
    return { status: "error", message: REASON_MESSAGES.slot_taken, fieldErrors: { slot: "Pick another time." } };
  }

  const hmo = site.theme.hmos.includes(hmoInput) ? hmoInput : null;
  const result = await createBooking({
    clinicId: site.clinic.id,
    fullName,
    mobile: mobile!,
    birthDate: birthDate || null,
    scheduledAt: toManilaTimestamp(date, time),
    branch: branch?.name ?? null,
    doctor: doctor?.name ?? null,
    hmo,
  });

  if (!result.ok) {
    return {
      status: "error",
      message: REASON_MESSAGES[result.reason] ?? "Something went wrong. Please try again or call the clinic.",
      fieldErrors: result.reason === "slot_taken" || result.reason === "invalid_slot" ? { slot: "Pick another time." } : {},
    };
  }

  const [y, m, d] = date.split("-").map(Number);
  return {
    status: "success",
    reference: result.reference,
    demo: result.demo,
    summary: {
      date: new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-PH", {
        weekday: "long",
        month: "long",
        day: "numeric",
        timeZone: "UTC",
      }),
      time: formatSlot(time),
      branch: site.theme.branches.length > 1 ? (branch?.name ?? null) : null,
      doctor: doctor?.name ?? null,
    },
  };
}
