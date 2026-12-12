"use server";

import { revalidatePath } from "next/cache";

import { clinicPublicUrl } from "@/lib/booking/manage-rules";
import { isUuid } from "@/lib/records/rules";
import { getStaffContext, type StaffContext } from "@/lib/staff/context";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { currentTime } from "@/lib/time";
import { getClinicConsult, getMyPresence, listClinicConsults, videoAvailability, type StaffConsult } from "@/lib/video/data";
import { addParticipant, closeMeeting, createMeeting, VideoProviderError } from "@/lib/video/realtimekit";
import { newJoinToken } from "@/lib/video/tokens";
import type { PresenceStatus } from "@/types/database";

/** 035: staff side of online video consultation. */

export type ActionResult<T = object> = ({ ok: true } & T) | { ok: false; message: string };

const ERRORS: Record<string, string> = {
  addon_required: "Online video consultation isn't on your package. The owner can add it under Settings > Add-ons.",
  not_enabled: "The clinic owner hasn't switched video consultations on yet (Settings > Video consults).",
  prc_required: "Add your PRC license number in Settings > Rx & certs before going online.",
  forbidden: "Only doctors and the clinic owner can take video consultations.",
  invalid_state: "This video visit has already moved on. Refresh the page.",
  not_found: "This video visit was not found.",
};

function errorMessage(raw: string | undefined): string {
  const key = Object.keys(ERRORS).find((k) => raw?.includes(k));
  return key ? ERRORS[key] : "Something went wrong. Please try again.";
}

async function clinicianContext(): Promise<StaffContext | null> {
  const ctx = await getStaffContext();
  if (!ctx || ctx.role === "secretary" || videoAvailability(ctx) !== "ready") return null;
  return ctx;
}

/** Go online / offline, and the 30-second heartbeat (same call). */
export async function setPresenceAction(status: "online" | "offline"): Promise<ActionResult<{ status: PresenceStatus }>> {
  const ctx = await clinicianContext();
  if (!ctx) return { ok: false, message: ERRORS.forbidden };
  const supabase = await createClient();
  if (!supabase) return { ok: false, message: "Not signed in." };
  const { data, error } = await supabase.rpc("set_doctor_presence", { p_clinic_id: ctx.clinic.id, p_status: status });
  if (error) return { ok: false, message: errorMessage(error.message) };
  return { ok: true, status: data ?? status };
}

/** The Video page's list, for its 10-second refresh. */
export async function listConsultsAction(): Promise<ActionResult<{ consults: StaffConsult[]; presence: PresenceStatus }>> {
  const ctx = await getStaffContext();
  if (!ctx || videoAvailability(ctx) !== "ready") return { ok: false, message: "Video consultations are not available." };
  const now = currentTime();
  const [consults, presence] = await Promise.all([listClinicConsults(ctx, now), getMyPresence(ctx, now)]);
  return { ok: true, consults, presence: presence.status };
}

/**
 * Starts (or rejoins) the call: makes the private room on first start, marks
 * the visit In consult and the doctor Busy, and returns this doctor's join token.
 */
export async function startCallAction(consultId: string): Promise<ActionResult<{ authToken: string }>> {
  const ctx = await clinicianContext();
  if (!ctx || !isUuid(consultId)) return { ok: false, message: ERRORS.forbidden };
  const consult = await getClinicConsult(ctx, consultId);
  if (!consult) return { ok: false, message: ERRORS.not_found };
  if (!["waiting", "in_call"].includes(consult.status)) return { ok: false, message: ERRORS.invalid_state };

  let meetingId = consult.meeting_id;
  try {
    // The room title carries no patient data.
    meetingId ??= await createMeeting(`${ctx.clinic.slug} video visit`);
  } catch (error) {
    console.error("createMeeting failed:", error instanceof VideoProviderError ? error.message : "unknown");
    return { ok: false, message: "The video service could not open a room. Please try again." };
  }

  const supabase = await createClient();
  if (!supabase) return { ok: false, message: "Not signed in." };
  const { data: started, error } = await supabase.rpc("video_consult_start", { p_id: consultId, p_meeting_id: meetingId });
  if (error || !started) return { ok: false, message: errorMessage(error?.message) };

  const presence = await getMyPresence(ctx, currentTime());
  const { data: me } = await createAdminClient().from("clinic_members").select("display_name").eq("id", presence.memberId ?? "").maybeSingle();
  try {
    const authToken = await addParticipant(started.meeting_id ?? meetingId, {
      name: me?.display_name?.trim() || "Doctor",
      role: "host",
      customId: `member-${presence.memberId ?? ctx.userId}`,
    });
    revalidatePath("/app/video");
    return { ok: true, authToken };
  } catch {
    return { ok: false, message: "The video service could not let you in. Please try again." };
  }
}

/** Ends the call for everyone and closes the room. The visit stays In consult for notes. */
export async function endCallAction(consultId: string): Promise<ActionResult> {
  const ctx = await clinicianContext();
  if (!ctx || !isUuid(consultId)) return { ok: false, message: ERRORS.forbidden };
  const supabase = await createClient();
  if (!supabase) return { ok: false, message: "Not signed in." };
  const { data, error } = await supabase.rpc("video_consult_end", { p_id: consultId });
  if (error || !data) return { ok: false, message: errorMessage(error?.message) };
  if (data.meeting_id) await closeMeeting(data.meeting_id);
  revalidatePath("/app/video");
  return { ok: true };
}

/** The doctor can't take this patient: paid visits become "refund due" for the owner. */
export async function declineConsultAction(consultId: string): Promise<ActionResult> {
  const ctx = await clinicianContext();
  if (!ctx || !isUuid(consultId)) return { ok: false, message: ERRORS.forbidden };
  const supabase = await createClient();
  if (!supabase) return { ok: false, message: "Not signed in." };
  const { error } = await supabase.rpc("video_consult_decline", { p_id: consultId });
  if (error) return { ok: false, message: errorMessage(error.message) };
  revalidatePath("/app/video");
  return { ok: true };
}

/**
 * A booked teleconsult: a private video link for the patient (a new one each
 * time; older links stop working). Send it by SMS or Messenger.
 */
export async function createVideoLinkAction(appointmentId: string): Promise<ActionResult<{ url: string; consultId: string }>> {
  const ctx = await clinicianContext();
  if (!ctx || !isUuid(appointmentId)) return { ok: false, message: ERRORS.forbidden };
  const supabase = await createClient();
  if (!supabase) return { ok: false, message: "Not signed in." };
  const { token, hash } = newJoinToken();
  const { data, error } = await supabase.rpc("video_consult_for_appointment", { p_appointment_id: appointmentId, p_join_hash: hash });
  if (error || !data) return { ok: false, message: errorMessage(error?.message) };
  const { data: clinic } = await createAdminClient().from("clinics").select("slug, custom_domain").eq("id", ctx.clinic.id).single();
  revalidatePath(`/app/consult/${appointmentId}`);
  return { ok: true, url: clinicPublicUrl(clinic ?? { slug: ctx.clinic.slug, custom_domain: null }, `/online/r/${token}`), consultId: data.id };
}
