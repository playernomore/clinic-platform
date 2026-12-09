"use server";

import { after } from "next/server";

import { slotsFor, resolveSelection } from "@/lib/booking/booking";
import { formatSlot, isDateString, isTimeString, manilaNow, toManilaTimestamp } from "@/lib/booking/slots";
import { issueBookingCode } from "@/lib/booking/manage";
import { manageUrl } from "@/lib/booking/manage-rules";
import { createBooking } from "@/lib/booking/store";
import {
  normalizeEmail,
  normalizeName,
  normalizePhMobile,
  validateBirthDate,
  validateFullName,
  type BookingFieldErrors,
} from "@/lib/booking/validate";
import { planConfirmations, sendConfirmations, type ConfirmationJob } from "@/lib/notify";
import { smsCreditBalance } from "@/lib/notify/credits";
import { clientIp } from "@/lib/security/client-ip";
import { BOOKING_SUBMIT_RULE, SLOT_LOOKUP_RULE, takeToken } from "@/lib/security/throttle";
import { verifyTurnstile } from "@/lib/security/turnstile";
import { getSiteClinic } from "@/lib/site";
import { isValidSlug } from "@/lib/tenant";
import { currentTime } from "@/lib/time";

export type SlotsResult = { ok: true; slots: string[]; fullMessage: string | null } | { ok: false; message: string };

const FULL_MESSAGES = {
  branch: "This day is fully booked online. Please pick another day, or call the clinic.",
  doctor: "This doctor is fully booked on this day. Please pick another day or another doctor.",
} as const;

export type BookingState =
  | { status: "idle" }
  | { status: "error"; message: string; fieldErrors: BookingFieldErrors }
  | {
      status: "success";
      reference: string;
      demo: boolean;
      /** 012: cancel/reschedule link code (null when the clinic turned it off). */
      manageCode: string | null;
      summary: { date: string; time: string; branch: string | null; doctor: string | null };
      confirmations: {
        /** "off" when the clinic has no SMS add-on. */
        sms: "queued" | "preview" | "off";
        email: "queued" | "preview" | "off";
        /** Shown as "the SMS the patient would get" when not actually sent. */
        smsPreview: string | null;
        /** Subject line of the email preview when not actually sent. */
        emailPreview: string | null;
      };
    };

/** Forms submitted faster than this after the details step opened are treated as bots. */
const MIN_FILL_MS = 3000;
const BOT_MESSAGE = "We couldn't verify this request. Please wait a moment and try again.";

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
  if (!takeToken("slots", await clientIp(), SLOT_LOOKUP_RULE, currentTime().getTime())) {
    return { ok: false, message: "Too many requests. Please wait a minute and try again." };
  }

  const { branch, doctor, valid } = resolveSelection(site, input.branchId, input.doctorId);
  if (!valid) return { ok: false, message: "Please pick a branch and doctor first." };

  try {
    const result = await slotsFor(site, branch, doctor, input.date, currentTime());
    return { ok: true, slots: result.slots, fullMessage: result.full ? FULL_MESSAGES[result.full] : null };
  } catch {
    return { ok: false, message: "We couldn't load available times. Please try again." };
  }
}

const REASON_MESSAGES: Record<string, string> = {
  slot_taken: "Sorry, that time was just taken. Please pick another slot.",
  day_full: "Sorry, that day just became fully booked. Please pick another day.",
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

  // Bot checks, cheapest first: honeypot and fill time here; throttle and Turnstile below.
  const startedAt = Number(field(formData, "startedAt"));
  if (field(formData, "website") || !Number.isFinite(startedAt) || now.getTime() - startedAt < MIN_FILL_MS) {
    return { status: "error", message: BOT_MESSAGE, fieldErrors: {} };
  }

  const fullName = normalizeName(field(formData, "fullName"));
  const mobile = normalizePhMobile(field(formData, "mobile"));
  const email = normalizeEmail(field(formData, "email"));
  const birthDate = field(formData, "birthDate");
  const date = field(formData, "date");
  const time = field(formData, "time");
  const hmoInput = field(formData, "hmo");
  const consent = formData.get("consent") === "on";

  const fieldErrors: BookingFieldErrors = {};
  const nameError = validateFullName(fullName);
  if (nameError) fieldErrors.fullName = nameError;
  if (!mobile) fieldErrors.mobile = "Enter a mobile number like 0917 123 4567.";
  if (email === null) fieldErrors.email = "Enter a valid email, or leave it blank.";
  const birthError = validateBirthDate(birthDate, manilaNow(now).date);
  if (birthError) fieldErrors.birthDate = birthError;
  if (!consent) fieldErrors.consent = "Please agree so we can schedule your visit.";
  if (!isDateString(date) || !isTimeString(time)) fieldErrors.slot = "Please pick a date and time.";
  if (Object.keys(fieldErrors).length) {
    return { status: "error", message: "Please check the highlighted fields.", fieldErrors };
  }

  // Throttle and Turnstile run after field validation, so typos don't use up the
  // patient's attempts or the single-use Turnstile token.
  const ip = await clientIp();
  if (!takeToken("book", ip, BOOKING_SUBMIT_RULE, now.getTime())) {
    return {
      status: "error",
      message: "Too many booking attempts from this connection. Please wait a few minutes or call the clinic.",
      fieldErrors: {},
    };
  }
  const human = await verifyTurnstile(field(formData, "cf-turnstile-response"), ip);
  if (!human.ok && human.reason !== "unavailable") {
    return { status: "error", message: "Please complete the security check and try again.", fieldErrors: {} };
  }

  const { branch, doctor, valid } = resolveSelection(site, field(formData, "branchId"), field(formData, "doctorId"));
  if (!valid) return { status: "error", message: "Please pick a branch and doctor.", fieldErrors: {} };

  // Re-check the slot is still open right before booking.
  const open = await slotsFor(site, branch, doctor, date, now).catch(() => null);
  if (open?.full) {
    return { status: "error", message: FULL_MESSAGES[open.full], fieldErrors: { slot: "Pick another day." } };
  }
  if (!open?.slots.includes(time)) {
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

  const manageCode = site.theme.patientChanges
    ? await issueBookingCode(site.clinic.id, result.reference, mobile!, now).catch(() => null)
    : null;

  const [y, m, d] = date.split("-").map(Number);
  const day = new Date(Date.UTC(y, m - 1, d));
  const job: ConfirmationJob = {
    clinicId: site.clinic.id,
    reference: result.reference,
    mobile: mobile!,
    email: email || null,
    replyTo: site.theme.email,
    message: {
      clinicName: site.clinic.name,
      reference: result.reference,
      dateLabel: day.toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }),
      timeLabel: formatSlot(time),
      branch: site.theme.branches.length > 1 ? (branch?.name ?? null) : null,
      doctor: doctor?.name ?? null,
      clinicPhone: branch?.phone ?? site.theme.phone,
      manageUrl: manageCode ? manageUrl(site.clinic, manageCode) : null,
      language: site.theme.smsLanguage,
    },
  };
  const plan = planConfirmations(job, result.demo, (await smsCreditBalance(site.clinic.id)) > 0);
  if (plan.sms === "queued" || plan.email === "queued") after(() => sendConfirmations(job, plan));

  return {
    status: "success",
    reference: result.reference,
    demo: result.demo,
    manageCode,
    confirmations: {
      sms: plan.sms,
      email: plan.email,
      smsPreview: plan.sms === "preview" ? plan.smsText : null,
      emailPreview: plan.email === "preview" ? plan.emailSubject : null,
    },
    summary: {
      date: day.toLocaleDateString("en-PH", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }),
      time: formatSlot(time),
      branch: site.theme.branches.length > 1 ? (branch?.name ?? null) : null,
      doctor: doctor?.name ?? null,
    },
  };
}
