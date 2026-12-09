import "server-only";

import type { MemberRole } from "@/types/database";
import { demoGetBranding, demoPutBranding } from "@/lib/demo/branding-store";
import { demoClinicById, demoMembers, demoSetMemberProfile, demoUpdateClinic } from "@/lib/demo/clinic-registry";
import { logAudit } from "@/lib/staff/audit";
import { isSafeImage } from "./image-check";
import type { StaffContext } from "@/lib/staff/context";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/**
 * Rx letterhead and doctor credentials (015). Text fields go through the
 * update_doctor_profile() / update_clinic_rx_details() RPCs as the signed-in
 * user. Images (Rx logo, signatures) live in the private clinic-branding
 * bucket, which only the service role can touch: this module checks the role
 * first, then reads or writes with the service role.
 */

export const BRANDING_BUCKET = "clinic-branding";
export const BRANDING_MAX_BYTES = 2 * 1024 * 1024;
const BRANDING_TYPES: Record<string, "png" | "jpg"> = { "image/png": "png", "image/jpeg": "jpg" };

export type DoctorProfile = {
  memberId: string;
  userId: string;
  role: MemberRole;
  email: string | null;
  displayName: string | null;
  prcNumber: string | null;
  ptrNumber: string | null;
  s2Number: string | null;
  specialty: string | null;
  signaturePath: string | null;
};

export type DocumentsResult = { ok: true; message: string } | { ok: false; message: string };

const ERRORS: Record<string, string> = {
  forbidden: "You can only change your own details. The clinic owner can change everyone's.",
  invalid_prc: "PRC license numbers are 4 to 10 digits.",
  too_long: "One of the fields is too long.",
};

function message(error: { message?: string } | null): string {
  const raw = error?.message ?? "";
  const key = Object.keys(ERRORS).find((code) => raw.includes(code));
  return key ? ERRORS[key] : "The details could not be saved. Please try again.";
}

/** Owners and doctors: the people whose names go on documents. */
export async function listDoctorProfiles(ctx: StaffContext): Promise<DoctorProfile[]> {
  if (ctx.mode === "demo") {
    return demoMembers(ctx.clinic.id)
      .filter((member) => member.is_active && member.role !== "secretary")
      .map((member) => ({
        memberId: member.id,
        userId: member.user_id,
        role: member.role,
        email: member.email,
        displayName: member.display_name ?? null,
        prcNumber: member.prc_number ?? null,
        ptrNumber: member.ptr_number ?? null,
        s2Number: member.s2_number ?? null,
        specialty: member.specialty ?? null,
        signaturePath: member.signature_path ?? null,
      }));
  }
  const supabase = await createClient();
  if (!supabase) return [];
  const { data } = await supabase
    .from("clinic_members")
    .select("id, user_id, role, display_name, prc_number, ptr_number, s2_number, specialty, signature_path")
    .eq("clinic_id", ctx.clinic.id)
    .eq("is_active", true)
    .in("role", ["owner", "doctor"]);
  let emails = new Map<string, string>();
  if (ctx.role === "owner") {
    const { data: roster } = await supabase.rpc("get_clinic_members", { p_clinic_id: ctx.clinic.id });
    emails = new Map((roster ?? []).map((row) => [row.id, row.email]));
  }
  return (data ?? []).map((row) => ({
    memberId: row.id,
    userId: row.user_id,
    role: row.role,
    email: emails.get(row.id) ?? null,
    displayName: row.display_name ?? null,
    prcNumber: row.prc_number ?? null,
    ptrNumber: row.ptr_number ?? null,
    s2Number: row.s2_number ?? null,
    specialty: row.specialty ?? null,
    signaturePath: row.signature_path ?? null,
  }));
}

/** Who may edit this member's credentials and signature. */
export function canEditProfile(ctx: StaffContext, profile: Pick<DoctorProfile, "userId">): boolean {
  return ctx.role === "owner" || (ctx.role === "doctor" && profile.userId === ctx.userId);
}

export type ProfileInput = {
  displayName: string;
  prcNumber: string;
  ptrNumber: string;
  s2Number: string;
  specialty: string;
};

function clean(value: string, max: number): string | null {
  const text = value.replace(/\s+/g, " ").trim();
  return text ? text.slice(0, max) : null;
}

export async function saveDoctorProfile(ctx: StaffContext, memberId: string, input: ProfileInput, now: Date): Promise<DocumentsResult> {
  const profile = (await listDoctorProfiles(ctx)).find((item) => item.memberId === memberId);
  if (!profile || !canEditProfile(ctx, profile)) return { ok: false, message: ERRORS.forbidden };
  const values = {
    display_name: clean(input.displayName, 120),
    prc_number: clean(input.prcNumber, 20),
    ptr_number: clean(input.ptrNumber, 30),
    s2_number: clean(input.s2Number, 30),
    specialty: clean(input.specialty, 80),
  };
  if (values.prc_number && !/^\d{4,10}$/.test(values.prc_number)) return { ok: false, message: ERRORS.invalid_prc };

  if (ctx.mode === "demo") {
    demoSetMemberProfile(ctx.clinic.id, memberId, values);
    await logAudit(ctx, "member.credentials_updated", "clinic_members", memberId, {}, now);
    return { ok: true, message: "Details saved." };
  }
  const supabase = await createClient();
  if (!supabase) return { ok: false, message: "Sign-in is not configured." };
  const { error } = await supabase.rpc("update_doctor_profile", {
    p_member_id: memberId,
    p_display_name: values.display_name,
    p_prc_number: values.prc_number,
    p_ptr_number: values.ptr_number,
    p_s2_number: values.s2_number,
    p_specialty: values.specialty,
  });
  if (error) return { ok: false, message: message(error) };
  return { ok: true, message: "Details saved." };
}

export async function saveRxDetails(ctx: StaffContext, address: string, phone: string, now: Date): Promise<DocumentsResult> {
  if (ctx.role !== "owner") return { ok: false, message: "Only the clinic owner can change the letterhead." };
  const values = { clinic_address: clean(address, 300), clinic_phone: clean(phone, 60) };
  if (ctx.mode === "demo") {
    demoUpdateClinic(ctx.clinic.id, values);
    await logAudit(ctx, "clinic.rx_details_updated", "clinics", ctx.clinic.id, {}, now);
    return { ok: true, message: "Letterhead saved." };
  }
  const supabase = await createClient();
  if (!supabase) return { ok: false, message: "Sign-in is not configured." };
  const { error } = await supabase.rpc("update_clinic_rx_details", {
    p_clinic_id: ctx.clinic.id,
    p_address: values.clinic_address,
    p_phone: values.clinic_phone,
  });
  if (error) return { ok: false, message: message(error) };
  return { ok: true, message: "Letterhead saved." };
}

/** PNG or JPEG by its first bytes, whatever the browser claimed. */
function sniff(bytes: Uint8Array): "image/png" | "image/jpeg" | null {
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
}

/**
 * Stores the Rx logo (owners) or a doctor's signature (owners, or the doctor).
 * Path: {clinic_id}/logo.{ext} or {clinic_id}/signatures/{member_id}.{ext}
 */
export async function uploadBrandingImage(
  ctx: StaffContext,
  target: { kind: "logo" } | { kind: "signature"; memberId: string },
  file: File,
  now: Date,
): Promise<DocumentsResult> {
  if (file.size > BRANDING_MAX_BYTES) return { ok: false, message: "Use an image under 2 MB." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = sniff(bytes);
  if (!mime) return { ok: false, message: "Use a PNG or JPG image." };
  if (!isSafeImage(bytes, mime)) {
    return { ok: false, message: "This image could not be read. Save it again as a regular PNG or JPG (not interlaced)." };
  }

  let path: string;
  if (target.kind === "logo") {
    if (ctx.role !== "owner") return { ok: false, message: "Only the clinic owner can change the letterhead logo." };
    path = `${ctx.clinic.id}/logo-${crypto.randomUUID()}.${BRANDING_TYPES[mime]}`;
  } else {
    const profile = (await listDoctorProfiles(ctx)).find((item) => item.memberId === target.memberId);
    if (!profile || !canEditProfile(ctx, profile)) return { ok: false, message: ERRORS.forbidden };
    path = `${ctx.clinic.id}/signatures/${target.memberId}-${crypto.randomUUID()}.${BRANDING_TYPES[mime]}`;
  }

  if (ctx.mode === "demo") {
    demoPutBranding(path, bytes, mime);
    if (target.kind === "logo") demoUpdateClinic(ctx.clinic.id, { rx_logo_path: path });
    else demoSetMemberProfile(ctx.clinic.id, target.memberId, { signature_path: path });
  } else {
    const admin = createAdminClient();
    const { error } = await admin.storage.from(BRANDING_BUCKET).upload(path, bytes, { contentType: mime, upsert: false });
    if (error) return { ok: false, message: "The image could not be uploaded. Please try again." };
    const previous =
      target.kind === "logo"
        ? ctx.clinic.rx_logo_path
        : ((await admin.from("clinic_members").select("signature_path").eq("id", target.memberId).maybeSingle()).data?.signature_path ?? null);
    const update =
      target.kind === "logo"
        ? await admin.from("clinics").update({ rx_logo_path: path }).eq("id", ctx.clinic.id)
        : await admin.from("clinic_members").update({ signature_path: path }).eq("id", target.memberId).eq("clinic_id", ctx.clinic.id);
    if (update.error) {
      await admin.storage.from(BRANDING_BUCKET).remove([path]);
      return { ok: false, message: "The image could not be saved. Please try again." };
    }
    if (previous && previous.startsWith(`${ctx.clinic.id}/`)) await admin.storage.from(BRANDING_BUCKET).remove([previous]);
  }
  await logAudit(
    ctx,
    target.kind === "logo" ? "clinic.rx_logo_updated" : "member.signature_updated",
    target.kind === "logo" ? "clinics" : "clinic_members",
    target.kind === "logo" ? ctx.clinic.id : target.memberId,
    {},
    now,
  );
  return { ok: true, message: target.kind === "logo" ? "Letterhead logo saved." : "Signature saved." };
}

/** Image bytes for the PDF or the settings preview. Only paths inside the clinic's folder. */
export async function readBrandingImage(
  ctx: Pick<StaffContext, "mode" | "clinic">,
  path: string | null | undefined,
): Promise<{ bytes: Uint8Array; mime: string } | null> {
  if (!path || !path.startsWith(`${ctx.clinic.id}/`)) return null;
  if (ctx.mode === "demo") {
    const image = demoGetBranding(path);
    return image && isSafeImage(image.bytes, image.mime) ? image : null;
  }
  const { data, error } = await createAdminClient().storage.from(BRANDING_BUCKET).download(path);
  if (error || !data) return null;
  const bytes = new Uint8Array(await data.arrayBuffer());
  const mime = sniff(bytes);
  return mime && isSafeImage(bytes, mime) ? { bytes, mime } : null;
}

/** Address/phone for the letterhead: the Rx details, else the website contact. */
export function letterheadContact(ctx: StaffContext) {
  const clinic = ctx.mode === "demo" ? (demoClinicById(ctx.clinic.id) ?? ctx.clinic) : ctx.clinic;
  const branch = ctx.theme.branches[0];
  return {
    address: clinic.clinic_address ?? ctx.theme.address ?? branch?.address ?? null,
    phone: clinic.clinic_phone ?? ctx.theme.phone ?? branch?.phone ?? null,
    email: ctx.theme.email ?? null,
    logoPath: clinic.rx_logo_path ?? null,
  };
}
