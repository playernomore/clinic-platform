import "server-only";

import type { Json } from "@/types/database";
import { demoClinicById, demoSetTheme } from "@/lib/demo/clinic-registry";
import type { PrivacyKitInput } from "@/lib/export/privacy-kit";
import { logAudit } from "@/lib/staff/audit";
import type { StaffContext } from "@/lib/staff/context";
import { createClient } from "@/lib/supabase/server";

/**
 * RA 10173 Clinic Privacy Starter Kit (020): the owner names the Data
 * Protection Officer once; the Privacy Notice and DPA print from it.
 */

export type PrivacyResult = { ok: true; message: string } | { ok: false; message: string };

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const ERRORS: Record<string, string> = {
  forbidden: "Only the clinic owner can change this.",
  invalid_name: "Enter the Data Protection Officer's name (up to 120 characters).",
  invalid_email: "Enter a valid email address.",
  invalid_phone: "The phone number is too long.",
  contact_required: "Add an email or a phone number for the Data Protection Officer.",
};

export function checkPrivacyContact(input: { dpoName: string; dpoEmail: string; dpoPhone: string }): string | null {
  const name = input.dpoName.trim();
  const email = input.dpoEmail.trim().toLowerCase();
  const phone = input.dpoPhone.trim();
  if (!name || name.length > 120) return "invalid_name";
  if (email && (email.length > 254 || !EMAIL.test(email))) return "invalid_email";
  if (phone.length > 40) return "invalid_phone";
  if (!email && !phone) return "contact_required";
  return null;
}

export async function savePrivacyContact(
  ctx: StaffContext,
  input: { dpoName: string; dpoEmail: string; dpoPhone: string },
  now: Date,
): Promise<PrivacyResult> {
  if (ctx.role !== "owner") return { ok: false, message: ERRORS.forbidden };
  const problem = checkPrivacyContact(input);
  if (problem) return { ok: false, message: ERRORS[problem] };
  const dpoEmail = input.dpoEmail.trim().toLowerCase() || null;
  const dpoPhone = input.dpoPhone.trim() || null;
  const done = { ok: true as const, message: "Saved. Print the Privacy Notice and DPA below." };

  if (ctx.mode === "demo") {
    const clinic = demoClinicById(ctx.clinic.id);
    const theme = clinic?.theme_config && typeof clinic.theme_config === "object" && !Array.isArray(clinic.theme_config) ? clinic.theme_config : {};
    const privacy: Record<string, Json> = { dpoName: input.dpoName.trim() };
    if (dpoEmail) privacy.dpoEmail = dpoEmail;
    if (dpoPhone) privacy.dpoPhone = dpoPhone;
    demoSetTheme(ctx.clinic.id, { ...theme, privacy });
    await logAudit(ctx, "privacy.contact_updated", "clinics", ctx.clinic.id, {}, now);
    return done;
  }
  const supabase = await createClient();
  if (!supabase) return { ok: false, message: "Please sign in again." };
  const { error } = await supabase.rpc("set_clinic_privacy_contact", {
    p_clinic_id: ctx.clinic.id,
    p_dpo_name: input.dpoName,
    p_dpo_email: dpoEmail,
    p_dpo_phone: dpoPhone,
  });
  if (error) {
    const code = Object.keys(ERRORS).find((key) => error.message.includes(key));
    return { ok: false, message: code ? ERRORS[code] : "It could not be saved. Please try again." };
  }
  return done;
}

/** What the kit prints, or null until a DPO is named. */
export function privacyKitInput(ctx: StaffContext, now: Date): PrivacyKitInput | null {
  const dpo = ctx.theme.privacy;
  if (!dpo) return null;
  return {
    clinicName: ctx.clinic.name,
    address: ctx.clinic.clinic_address ?? ctx.theme.address ?? ctx.theme.branches[0]?.address ?? null,
    phone: ctx.clinic.clinic_phone ?? ctx.theme.phone,
    email: ctx.theme.email,
    branches: ctx.theme.branches.map((branch) => branch.name),
    dpoName: dpo.dpoName,
    dpoEmail: dpo.dpoEmail,
    dpoPhone: dpo.dpoPhone,
    dateLabel: now.toLocaleDateString("en-PH", { month: "long", day: "numeric", year: "numeric", timeZone: "Asia/Manila" }),
    driveBackup: ctx.clinic.drive_sync_enabled,
  };
}
