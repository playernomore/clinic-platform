import "server-only";

import { clinicPublicUrl } from "@/lib/booking/manage-rules";
import { demoIssuePortalCode, demoRevokePortalCodes } from "@/lib/demo/portal-store";
import {
  DemoError,
  demoAppointment,
  demoFileBytes,
  demoLogAudit,
  demoPatient,
  demoSetPaid,
  demoSetTeleconsult,
} from "@/lib/demo/staff-store";
import { isSafeImage, sniffImage } from "@/lib/settings/image-check";
import type { StaffContext } from "@/lib/staff/context";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { PAYMENT_PROOF_BUCKET } from "./portal";
import { isMeetingUrl, isPaymentProofPathFor } from "./rules";

/**
 * Staff side of the portal (016): portal links, teleconsult settings, Mark
 * paid, and viewing a patient's proof of payment. Any clinic member may use
 * these; the RPCs check membership again.
 */

export type StaffPortalResult<T = null> = { ok: true; value: T; message: string } | { ok: false; message: string };

const ERRORS: Record<string, string> = {
  forbidden: "That visit or patient is not in your clinic.",
  no_mobile: "Add the patient's mobile number first. The portal asks for its last 4 digits.",
  invalid_url: "Use the full https:// meeting link from Google Meet, Zoom or similar.",
  invalid_type: "Choose in person or teleconsult.",
};

function message(raw: string | undefined, fallback: string): string {
  const key = Object.keys(ERRORS).find((code) => (raw ?? "").includes(code));
  return key ? ERRORS[key] : fallback;
}

async function db() {
  const supabase = await createClient();
  if (!supabase) throw new Error("Supabase is not configured");
  return supabase;
}

export function portalUrl(ctx: StaffContext, code: string): string {
  return clinicPublicUrl({ slug: ctx.clinic.slug, custom_domain: null }, `/p/${code}`);
}

/** A new portal link (the old one stops working). The code is shown once. */
export async function issuePortalLink(ctx: StaffContext, patientId: string, now: Date): Promise<StaffPortalResult<string>> {
  if (ctx.mode === "demo") {
    const chart = demoPatient(ctx.clinic.id, patientId, now);
    if (!chart) return { ok: false, message: ERRORS.forbidden };
    if (!/\d{4}$/.test(chart.patient.mobile_number ?? "")) return { ok: false, message: ERRORS.no_mobile };
    const code = demoIssuePortalCode(ctx.clinic.id, patientId);
    demoLogAudit(ctx.clinic.id, "patient.portal_link_issued", "patients", patientId, {}, now);
    return { ok: true, value: portalUrl(ctx, code), message: "Portal link created. Any older link no longer works." };
  }
  const { data, error } = await (await db()).rpc("issue_portal_link", { p_patient_id: patientId });
  if (error || !data) return { ok: false, message: message(error?.message, "The link could not be created. Please try again.") };
  return { ok: true, value: portalUrl(ctx, data), message: "Portal link created. Any older link no longer works." };
}

export async function revokePortalLink(ctx: StaffContext, patientId: string, now: Date): Promise<StaffPortalResult> {
  if (ctx.mode === "demo") {
    if (!demoPatient(ctx.clinic.id, patientId, now)) return { ok: false, message: ERRORS.forbidden };
    demoRevokePortalCodes(ctx.clinic.id, patientId);
    demoLogAudit(ctx.clinic.id, "patient.portal_link_revoked", "patients", patientId, {}, now);
    return { ok: true, value: null, message: "Portal link turned off." };
  }
  const { error } = await (await db()).rpc("revoke_portal_link", { p_patient_id: patientId });
  if (error) return { ok: false, message: message(error.message, "The link could not be turned off. Please try again.") };
  return { ok: true, value: null, message: "Portal link turned off." };
}

export type TeleconsultInput = { consultType: "in_person" | "teleconsult"; meetingUrl: string | null; holdDocuments: boolean };

export async function setTeleconsult(
  ctx: StaffContext,
  appointmentId: string,
  input: TeleconsultInput,
  now: Date,
): Promise<StaffPortalResult> {
  const url = input.consultType === "teleconsult" ? input.meetingUrl?.trim() || null : null;
  if (url && !isMeetingUrl(url)) return { ok: false, message: ERRORS.invalid_url };
  if (ctx.mode === "demo") {
    try {
      demoSetTeleconsult(ctx.clinic.id, appointmentId, { ...input, meetingUrl: url }, now);
    } catch (error) {
      return { ok: false, message: message(error instanceof DemoError ? error.message : "", "Could not save.") };
    }
    return { ok: true, value: null, message: "Visit settings saved." };
  }
  const { error } = await (await db()).rpc("set_appointment_teleconsult", {
    p_appointment_id: appointmentId,
    p_consult_type: input.consultType,
    p_meeting_url: url,
    p_hold_documents: input.holdDocuments,
  });
  if (error) return { ok: false, message: message(error.message, "The visit settings could not be saved.") };
  return { ok: true, value: null, message: "Visit settings saved." };
}

export async function setPaid(ctx: StaffContext, appointmentId: string, paid: boolean, now: Date): Promise<StaffPortalResult> {
  const done = paid ? "Marked paid. Held documents are now open in the patient's portal." : "Marked unpaid.";
  if (ctx.mode === "demo") {
    try {
      demoSetPaid(ctx.clinic.id, appointmentId, paid, now);
    } catch (error) {
      return { ok: false, message: message(error instanceof DemoError ? error.message : "", "Could not save.") };
    }
    return { ok: true, value: null, message: done };
  }
  const { error } = await (await db()).rpc("set_appointment_paid", { p_appointment_id: appointmentId, p_paid: paid });
  if (error) return { ok: false, message: message(error.message, "The payment status could not be saved.") };
  return { ok: true, value: null, message: done };
}

/** The patient's proof-of-payment image for a visit in the staff member's clinic. */
export async function readPaymentProof(
  ctx: StaffContext,
  appointmentId: string,
  now: Date,
): Promise<{ bytes: Uint8Array; mime: string } | null> {
  if (ctx.mode === "demo") {
    const path = demoAppointment(ctx.clinic.id, appointmentId, now)?.appointment.payment_proof_path;
    const file = path ? demoFileBytes(ctx.clinic.id, path, now) : null;
    return file && isSafeImage(file.bytes, file.mime) ? file : null;
  }
  // Membership check with the user's own client (RLS), then the service role reads the private bucket.
  const { data: appt } = await (await db())
    .from("appointments")
    .select("id, clinic_id, payment_proof_path")
    .eq("id", appointmentId)
    .eq("clinic_id", ctx.clinic.id)
    .maybeSingle();
  const path = appt?.payment_proof_path;
  if (!path || !isPaymentProofPathFor(path, ctx.clinic.id, appointmentId)) return null;
  const { data, error } = await createAdminClient().storage.from(PAYMENT_PROOF_BUCKET).download(path);
  if (error || !data) return null;
  const bytes = new Uint8Array(await data.arrayBuffer());
  const mime = sniffImage(bytes);
  return mime && isSafeImage(bytes, mime) ? { bytes, mime } : null;
}
