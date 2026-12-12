"use server";

import { manilaNow } from "@/lib/booking/slots";
import { clinicPublicUrl } from "@/lib/booking/manage-rules";
import { normalizeName, normalizePhMobile, validateBirthDate, validateFullName } from "@/lib/booking/validate";
import { clientIp } from "@/lib/security/client-ip";
import { BOOKING_SUBMIT_RULE, SLOT_LOOKUP_RULE, takeToken } from "@/lib/security/throttle";
import { verifyTurnstile } from "@/lib/security/turnstile";
import { getSiteClinic } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { isValidSlug } from "@/lib/tenant";
import { currentTime } from "@/lib/time";
import { startConsultCheckout } from "@/lib/video/clinic-paymongo";
import { getPatientRoom } from "@/lib/video/data";
import { getPublicVideoInfo } from "@/lib/video/public";
import { addParticipant } from "@/lib/video/realtimekit";
import { CONSENT_VERSION, type PatientRoomView, type PublicVideoInfo } from "@/lib/video/rules";
import { isJoinToken, newJoinToken } from "@/lib/video/tokens";

/** 035: the public side of online video consultation. */

export async function onlineDoctorsAction(slug: string): Promise<PublicVideoInfo> {
  if (!isValidSlug(slug)) return { available: false };
  if (!takeToken("video-list", await clientIp(), SLOT_LOOKUP_RULE, currentTime().getTime())) return { available: false };
  return getPublicVideoInfo(slug);
}

export type RequestFieldErrors = Partial<Record<"fullName" | "mobile" | "birthDate" | "consent" | "doctor", string>>;
export type RequestState =
  | { status: "idle" }
  | { status: "error"; message: string; fieldErrors: RequestFieldErrors }
  | { status: "redirect"; url: string };

const REASONS: Record<string, string> = {
  doctor_offline: "This doctor just went offline. Please pick another doctor.",
  too_many_requests: "This mobile number already has a video consultation waiting. Please finish that one first.",
  not_available: "Video consultations are not available at this clinic right now.",
  invalid_mobile: "Please enter a valid Philippine mobile number.",
};

const MIN_FILL_MS = 3000;

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Patient asks for an online doctor: checks, records consent, then sends them
 * to the clinic's PayMongo checkout. They come back to their waiting room.
 */
export async function requestVideoConsultAction(_prev: RequestState, formData: FormData): Promise<RequestState> {
  const slug = field(formData, "slug");
  const site = isValidSlug(slug) ? await getSiteClinic(slug) : null;
  if (!site) return { status: "error", message: "This clinic is not available.", fieldErrors: {} };
  const now = currentTime();

  const startedAt = Number(field(formData, "startedAt"));
  if (field(formData, "website") || !Number.isFinite(startedAt) || now.getTime() - startedAt < MIN_FILL_MS) {
    return { status: "error", message: "We couldn't verify this request. Please wait a moment and try again.", fieldErrors: {} };
  }

  const fullName = normalizeName(field(formData, "fullName"));
  const mobile = normalizePhMobile(field(formData, "mobile"));
  const birthDate = field(formData, "birthDate");
  const reason = field(formData, "reason").slice(0, 300);
  const memberId = field(formData, "memberId");
  const consent = formData.get("consent") === "on";

  const fieldErrors: RequestFieldErrors = {};
  const nameError = validateFullName(fullName);
  if (nameError) fieldErrors.fullName = nameError;
  if (!mobile) fieldErrors.mobile = "Enter a mobile number like 0917 123 4567.";
  const birthError = birthDate ? validateBirthDate(birthDate, manilaNow(now).date) : "Enter your birth date.";
  if (birthError) fieldErrors.birthDate = birthError;
  if (!consent) fieldErrors.consent = "Please read and agree to continue.";
  if (!/^[0-9a-f-]{36}$/i.test(memberId)) fieldErrors.doctor = "Please pick a doctor.";
  if (Object.keys(fieldErrors).length) return { status: "error", message: "Please check the highlighted fields.", fieldErrors };

  const ip = await clientIp();
  if (!takeToken("video-request", ip, BOOKING_SUBMIT_RULE, now.getTime())) {
    return { status: "error", message: "Too many attempts from this connection. Please wait a few minutes.", fieldErrors: {} };
  }
  const human = await verifyTurnstile(field(formData, "cf-turnstile-response"), ip);
  if (!human.ok && human.reason !== "unavailable") {
    return { status: "error", message: "Please complete the security check and try again.", fieldErrors: {} };
  }

  const info = await getPublicVideoInfo(site.clinic.slug);
  const doctor = info.available ? info.doctors.find((d) => d.memberId === memberId) : undefined;
  if (!doctor) return { status: "error", message: REASONS.doctor_offline, fieldErrors: { doctor: "Pick another doctor." } };

  const { token, hash } = newJoinToken();
  const { data: consult, error } = await createAdminClient().rpc("video_consult_request", {
    p_clinic_id: site.clinic.id,
    p_member_id: memberId,
    p_full_name: fullName,
    p_mobile: mobile!,
    p_birth_date: birthDate || null,
    p_reason: reason || null,
    p_consent_version: CONSENT_VERSION,
    p_join_hash: hash,
  });
  if (error || !consult) {
    const key = Object.keys(REASONS).find((k) => error?.message.includes(k));
    return { status: "error", message: key ? REASONS[key] : "Something went wrong. Please try again.", fieldErrors: {} };
  }

  const roomUrl = clinicPublicUrl(site.clinic, `/online/r/${token}`);
  const checkout = await startConsultCheckout(consult, {
    clinicName: site.clinic.name,
    doctorName: doctor.name,
    successUrl: roomUrl,
    cancelUrl: `${roomUrl}?cancelled=1`,
  });
  if (!checkout.ok) return { status: "error", message: checkout.message, fieldErrors: {} };
  return { status: "redirect", url: checkout.url };
}

/** The waiting room's refresh. */
export async function roomStatusAction(token: string): Promise<PatientRoomView | null> {
  if (!isJoinToken(token)) return null;
  if (!takeToken("video-room", await clientIp(), { limit: 40, windowMs: 60_000 }, currentTime().getTime())) return null;
  return (await getPatientRoom(token))?.view ?? null;
}

/** Consent for a booked teleconsult, before the patient can join. */
export async function roomConsentAction(token: string): Promise<boolean> {
  if (!isJoinToken(token)) return false;
  const room = await getPatientRoom(token);
  if (!room) return false;
  const { error } = await createAdminClient().rpc("video_consult_patient_consent", { p_id: room.consult.id, p_consent_version: CONSENT_VERSION });
  return !error;
}

export type JoinResult = { ok: true; authToken: string } | { ok: false; message: string };

/** The patient's own join token, once the doctor has started the call. */
export async function joinRoomAction(token: string): Promise<JoinResult> {
  if (!isJoinToken(token)) return { ok: false, message: "This link is not valid." };
  const room = await getPatientRoom(token);
  if (!room) return { ok: false, message: "This link is not valid." };
  const { consult } = room;
  if (!consult.consent_at) return { ok: false, message: "Please agree to the consultation terms first." };
  if (consult.status !== "in_call" || !consult.meeting_id) return { ok: false, message: "The doctor hasn't started the call yet." };
  try {
    const first = consult.full_name.split(" ")[0] ?? "Patient";
    const authToken = await addParticipant(consult.meeting_id, { name: first, role: "guest", customId: `patient-${consult.id}` });
    return { ok: true, authToken };
  } catch {
    return { ok: false, message: "The video service could not let you in. Please try again." };
  }
}
