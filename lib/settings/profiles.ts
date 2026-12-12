import "server-only";

import { BRANDING_BUCKET } from "@/lib/settings/documents";
import { isSafeImage, sniffImage } from "@/lib/settings/image-check";
import { logAudit } from "@/lib/staff/audit";
import type { StaffContext } from "@/lib/staff/context";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { ClinicMemberPrivateRow, MemberRole } from "@/types/database";

/**
 * 033: staff profiles. Everyone in the clinic sees a colleague's name, photo and role.
 * Email, mobile, home address and birthday are for the owner and the person themself only
 * (RLS on clinic_member_private). Address and birthday need the staff member's consent.
 * Reads run as the signed-in user (RLS); the photo upload uses the service role after the
 * same check save_member_profile() makes.
 */

export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;

export type ProfileResult = { ok: true; message: string } | { ok: false; message: string };

export type StaffProfile = {
  memberId: string;
  role: MemberRole;
  isActive: boolean;
  isYou: boolean;
  /** Sign-in email, shown to the owner and to the person. */
  loginEmail: string | null;
  displayName: string | null;
  hasPhoto: boolean;
  /** null when the viewer may not see contact details. */
  private: Pick<ClinicMemberPrivateRow, "contact_email" | "mobile" | "home_address" | "birthday" | "consent_at"> | null;
};

type MemberBasics = { id: string; user_id: string; role: MemberRole; is_active: boolean; display_name: string | null; photo_path: string | null };

async function db() {
  const supabase = await createClient();
  if (!supabase) throw new Error("Supabase is not configured");
  return supabase;
}

/** The clinic's roster with names and photos (everyone in the clinic may read this). */
export async function listMemberBasics(ctx: StaffContext): Promise<MemberBasics[]> {
  if (ctx.mode === "demo") return [];
  const { data } = await (await db())
    .from("clinic_members")
    .select("id, user_id, role, is_active, display_name, photo_path")
    .eq("clinic_id", ctx.clinic.id);
  return (data ?? []) as MemberBasics[];
}

/** One profile: "me" for the signed-in person, or a member id (owners only). */
export async function getStaffProfile(ctx: StaffContext, who: "me" | string): Promise<StaffProfile | null> {
  if (ctx.mode === "demo") return null;
  const roster = await listMemberBasics(ctx);
  const member = who === "me" ? roster.find((m) => m.user_id === ctx.userId) : roster.find((m) => m.id === who);
  if (!member) return null;
  const isYou = member.user_id === ctx.userId;
  if (!isYou && ctx.role !== "owner") return null;

  const supabase = await db();
  const [{ data: details }, loginEmail] = await Promise.all([
    supabase
      .from("clinic_member_private")
      .select("contact_email, mobile, home_address, birthday, consent_at")
      .eq("member_id", member.id)
      .maybeSingle(),
    (async () => {
      const { data } = await createAdminClient().auth.admin.getUserById(member.user_id);
      return data.user?.email ?? null;
    })(),
  ]);
  return {
    memberId: member.id,
    role: member.role,
    isActive: member.is_active,
    isYou,
    loginEmail,
    displayName: member.display_name,
    hasPhoto: !!member.photo_path,
    private: details ?? { contact_email: null, mobile: null, home_address: null, birthday: null, consent_at: null },
  };
}

export type ProfileInput = {
  displayName: string;
  contactEmail: string;
  mobile: string;
  homeAddress: string;
  birthday: string;
  consent: boolean;
};

const ERRORS: Record<string, string> = {
  forbidden: "You can only edit your own profile. The clinic owner can edit everyone's.",
  not_found: "Staff member not found.",
  invalid_name: "The name is too long.",
  invalid_email: "Enter a valid email address, or leave it empty.",
  invalid_mobile: "Enter a valid mobile number, e.g. 0917 123 4567.",
  invalid_address: "The address is too long (300 characters at most).",
  invalid_birthday: "Enter a real birthday, not in the future.",
  consent_required: "Tick the consent box to save a home address or birthday.",
};

export async function saveStaffProfile(ctx: StaffContext, memberId: string, input: ProfileInput): Promise<ProfileResult> {
  if (ctx.mode === "demo") return { ok: false, message: "Staff profiles are switched off in the demo." };
  const birthday = input.birthday.trim();
  if (birthday && !/^\d{4}-\d{2}-\d{2}$/.test(birthday)) return { ok: false, message: ERRORS.invalid_birthday };
  const { error } = await (await db()).rpc("save_member_profile", {
    p_member_id: memberId,
    p_display_name: input.displayName.trim().slice(0, 120) || null,
    p_contact_email: input.contactEmail.trim() || null,
    p_mobile: input.mobile.trim() || null,
    p_home_address: input.homeAddress.trim() || null,
    p_birthday: birthday || null,
    p_consent: input.consent,
  });
  if (error) {
    const code = Object.keys(ERRORS).find((key) => error.message.includes(key));
    return { ok: false, message: code ? ERRORS[code] : "The profile could not be saved. Please try again." };
  }
  return { ok: true, message: "Profile saved." };
}

/** Saves a staff photo: the owner for anyone, or the person for themself. */
export async function uploadStaffPhoto(ctx: StaffContext, memberId: string, file: File, now: Date): Promise<ProfileResult> {
  if (ctx.mode === "demo") return { ok: false, message: "Staff profiles are switched off in the demo." };
  if (file.size > PHOTO_MAX_BYTES) return { ok: false, message: "Use a photo under 2 MB." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = sniffImage(bytes);
  if (!mime || !isSafeImage(bytes, mime)) return { ok: false, message: "Use a PNG or JPG photo." };

  const member = (await listMemberBasics(ctx)).find((m) => m.id === memberId);
  if (!member) return { ok: false, message: ERRORS.not_found };
  if (ctx.role !== "owner" && member.user_id !== ctx.userId) return { ok: false, message: ERRORS.forbidden };

  const admin = createAdminClient();
  const path = `${ctx.clinic.id}/staff/${memberId}-${crypto.randomUUID()}.${mime === "image/png" ? "png" : "jpg"}`;
  const { error } = await admin.storage.from(BRANDING_BUCKET).upload(path, bytes, { contentType: mime, upsert: false });
  if (error) return { ok: false, message: "The photo could not be uploaded. Please try again." };
  const update = await admin.from("clinic_members").update({ photo_path: path }).eq("id", memberId).eq("clinic_id", ctx.clinic.id);
  if (update.error) {
    await admin.storage.from(BRANDING_BUCKET).remove([path]);
    return { ok: false, message: "The photo could not be saved. Please try again." };
  }
  if (member.photo_path?.startsWith(`${ctx.clinic.id}/staff/`)) await admin.storage.from(BRANDING_BUCKET).remove([member.photo_path]);
  await logAudit(ctx, "member.photo_updated", "clinic_members", memberId, {}, now);
  return { ok: true, message: "Photo saved." };
}

/** A colleague's photo, for anyone in the same clinic. */
export async function readStaffPhoto(ctx: StaffContext, memberId: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  if (ctx.mode === "demo") return null;
  const member = (await listMemberBasics(ctx)).find((m) => m.id === memberId);
  if (!member?.photo_path?.startsWith(`${ctx.clinic.id}/staff/`)) return null;
  const { data, error } = await createAdminClient().storage.from(BRANDING_BUCKET).download(member.photo_path);
  if (error || !data) return null;
  const bytes = new Uint8Array(await data.arrayBuffer());
  const mime = sniffImage(bytes);
  return mime && isSafeImage(bytes, mime) ? { bytes, mime } : null;
}
