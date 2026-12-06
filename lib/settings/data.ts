import "server-only";

import type { MemberRole } from "@/types/database";
import { dbLimitMessage, inviteUser, registryMessage, type AdminMember } from "@/lib/admin/data";
import {
  demoCreateImageUpload,
  demoInviteMember,
  demoMembers,
  demoSetTheme,
  demoUpdateMember,
} from "@/lib/demo/clinic-registry";
import { logAudit } from "@/lib/staff/audit";
import type { StaffContext } from "@/lib/staff/context";
import { createClient } from "@/lib/supabase/server";
import { DEMO_IMAGE_PREFIX } from "@/lib/theme";
import { LIMIT_MESSAGES, memberLimitError, ownerGuardError } from "./limits";
import { IMAGE_TYPES, checkImage, normalizeSiteDraft } from "./site";

/**
 * Clinic owner settings: website (theme_config), website images and staff.
 * Supabase paths run as the signed-in owner (RLS + 005 RPCs); only the email
 * invite itself needs the service role. Demo: the in-memory registry.
 */

export type SettingsResult = { ok: true; message: string } | { ok: false; message: string };

const PUBLIC_BUCKET = "clinic-public";

async function db() {
  const supabase = await createClient();
  if (!supabase) throw new Error("Supabase is not configured");
  return supabase;
}

// -----------------------------------------------------------------------------
// Website
// -----------------------------------------------------------------------------

const RPC_ERRORS: Record<string, string> = {
  branch_limit: "Your package doesn't include that many branches.",
  doctor_limit: "Your package doesn't include that many doctors.",
  theme_too_large: "The website content is too long. Shorten the about text or bios.",
  forbidden: "Only the clinic owner can edit the website.",
};

export async function saveSite(ctx: StaffContext, draft: unknown, now: Date): Promise<SettingsResult> {
  if (ctx.role !== "owner") return { ok: false, message: RPC_ERRORS.forbidden };
  const normalized = normalizeSiteDraft(draft, ctx.clinic.plan_tier, ctx.clinic.max_doctors);
  if (!normalized.ok) return { ok: false, message: normalized.error };

  if (ctx.mode === "demo") {
    demoSetTheme(ctx.clinic.id, normalized.theme);
    await logAudit(ctx, "clinic.site_updated", "clinics", ctx.clinic.id, {}, now);
    return { ok: true, message: "Website saved. Changes are live now." };
  }
  const { error } = await (await db()).rpc("update_clinic_site", {
    p_clinic_id: ctx.clinic.id,
    p_theme: normalized.theme,
  });
  if (error) {
    const known = Object.keys(RPC_ERRORS).find((code) => error.message.includes(code));
    return { ok: false, message: known ? RPC_ERRORS[known] : "The website could not be saved. Please try again." };
  }
  return { ok: true, message: "Website saved. Changes are live now." };
}

export type ImageUploadTarget =
  | { ok: true; uploadUrl: string; headers: Record<string, string>; publicUrl: string }
  | { ok: false; message: string };

/** Signed direct-to-storage upload for a logo or gallery photo (never proxied through Next.js). */
export async function createImageUpload(
  ctx: StaffContext,
  file: { size: number; type: string },
  now: Date,
): Promise<ImageUploadTarget> {
  if (ctx.role !== "owner") return { ok: false, message: RPC_ERRORS.forbidden };
  const problem = checkImage(file);
  if (problem) return { ok: false, message: problem };
  const headers = { "content-type": file.type, "x-upsert": "false", "cache-control": "max-age=31536000" };

  if (ctx.mode === "demo") {
    const key = demoCreateImageUpload(ctx.clinic.id, file.type, file.size, now);
    const url = `${DEMO_IMAGE_PREFIX}${key}`;
    return { ok: true, uploadUrl: url, headers, publicUrl: url };
  }

  // Path holds no names: {clinic_id}/site/{uuid}.{ext}
  const path = `${ctx.clinic.id}/site/${crypto.randomUUID()}.${IMAGE_TYPES[file.type]}`;
  const storage = (await db()).storage.from(PUBLIC_BUCKET);
  const { data, error } = await storage.createSignedUploadUrl(path);
  if (error || !data) {
    console.error("clinic-public signed upload failed:", error?.message);
    return { ok: false, message: "The upload could not start. Please try again." };
  }
  return { ok: true, uploadUrl: data.signedUrl, headers, publicUrl: storage.getPublicUrl(path).data.publicUrl };
}

// -----------------------------------------------------------------------------
// Staff
// -----------------------------------------------------------------------------

export async function listStaff(ctx: StaffContext): Promise<AdminMember[]> {
  if (ctx.mode === "demo") {
    return demoMembers(ctx.clinic.id).map(({ id, email, role, is_active, invite_pending }) => ({
      id,
      email,
      role,
      is_active,
      invite_pending,
    }));
  }
  const { data, error } = await (await db()).rpc("get_clinic_members", { p_clinic_id: ctx.clinic.id });
  if (error) throw new Error(error.message);
  return (data ?? []).map(({ id, email, role, is_active, invite_pending }) => ({ id, email, role, is_active, invite_pending }));
}

export async function inviteStaff(
  ctx: StaffContext,
  email: string,
  role: MemberRole,
  now: Date,
): Promise<SettingsResult> {
  if (ctx.role !== "owner") return { ok: false, message: "Only the clinic owner can invite staff." };

  if (ctx.mode === "demo") {
    try {
      demoInviteMember(ctx.clinic.id, email, role);
    } catch (error) {
      return { ok: false, message: registryMessage(error) };
    }
    await logAudit(ctx, "member.invited", "clinics", ctx.clinic.id, { email, role }, now);
    return { ok: true, message: `${email} added as ${roleLabel(role)}. In the demo no email is sent.` };
  }

  const roster = await listStaff(ctx);
  if (roster.some((member) => member.email === email)) return { ok: false, message: "That person is already on your staff." };
  const limit = memberLimitError(roster, { role, is_active: true }, ctx.clinic, null);
  if (limit) return { ok: false, message: LIMIT_MESSAGES[limit] };

  // The email invite needs the service role; the membership row goes in as the owner (RLS + seat trigger).
  const user = await inviteUser(email);
  if (!user.ok) return { ok: false, message: user.message };
  const { error } = await (await db())
    .from("clinic_members")
    .insert({ clinic_id: ctx.clinic.id, user_id: user.userId, role });
  if (error) return { ok: false, message: dbLimitMessage(error.message) ?? "The invite could not be saved." };
  await logAudit(ctx, "member.invited", "clinics", ctx.clinic.id, { email, role }, now);
  return { ok: true, message: `Invite sent to ${email}. They set a password from the email, then sign in.` };
}

export async function updateStaff(
  ctx: StaffContext,
  memberId: string,
  patch: { role?: MemberRole; is_active?: boolean },
  now: Date,
): Promise<SettingsResult> {
  if (ctx.role !== "owner") return { ok: false, message: "Only the clinic owner can change staff." };
  const roster = await listStaff(ctx);
  const current = roster.find((member) => member.id === memberId);
  if (!current) return { ok: false, message: "Staff member not found." };
  const next = { ...current, ...patch };
  const problem = ownerGuardError(roster, current, next) ?? memberLimitError(roster, next, ctx.clinic, current.id);
  if (problem) return { ok: false, message: LIMIT_MESSAGES[problem] };

  if (ctx.mode === "demo") {
    try {
      demoUpdateMember(ctx.clinic.id, memberId, patch);
    } catch (error) {
      return { ok: false, message: registryMessage(error) };
    }
  } else {
    const { error } = await (await db())
      .from("clinic_members")
      .update(patch)
      .eq("id", memberId)
      .eq("clinic_id", ctx.clinic.id);
    if (error) return { ok: false, message: dbLimitMessage(error.message) ?? "The change could not be saved." };
  }

  const action =
    patch.is_active === false ? "member.deactivated" : patch.is_active === true ? "member.reactivated" : "member.role_changed";
  await logAudit(ctx, action, "clinics", ctx.clinic.id, { email: current.email, ...(patch.role ? { role: patch.role } : {}) }, now);
  return {
    ok: true,
    message:
      patch.is_active === false
        ? `${current.email} can no longer sign in to this clinic.`
        : patch.is_active === true
          ? `${current.email} is active again.`
          : `${current.email} is now ${roleLabel(patch.role ?? current.role)}.`,
  };
}

export function roleLabel(role: MemberRole): string {
  return role === "secretary" ? "front desk" : role;
}
