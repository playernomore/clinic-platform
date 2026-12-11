import "server-only";

import type { ClinicRow, MemberRole } from "@/types/database";
import { dbLimitMessage, inviteUser, registryMessage, type AdminMember } from "@/lib/admin/data";
import {
  demoCreateImageUpload,
  demoDeleteImages,
  demoListImages,
  demoInviteMember,
  demoMembers,
  demoSetTheme,
  demoUpdateMember,
} from "@/lib/demo/clinic-registry";
import { logAudit } from "@/lib/staff/audit";
import type { StaffContext } from "@/lib/staff/context";
import type { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getUsage } from "@/lib/staff/data";
import { DEMO_IMAGE_PREFIX, parseThemeConfig } from "@/lib/theme";
import type { Json } from "@/types/database";
import { LIMIT_MESSAGES, memberLimitError, ownerGuardError } from "./limits";
import { IMAGE_TYPES, checkImage, normalizeSiteDraft, siteFeatures } from "./site";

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
  gallery_limit: "Your package doesn't include that many gallery photos.",
};

/** The clinic fields the website editor works with, for the owner and for VELTY staff alike. */
export type SiteClinic = Pick<
  ClinicRow,
  "id" | "plan_tier" | "max_doctors" | "max_branches" | "theme_config" | "storage_used_bytes" | "storage_quota_bytes"
>;

/** Bucket access for website images: the owner's RLS client, or the service role for the Control Panel. */
export type SiteStorage = ReturnType<typeof createAdminClient>["storage"];

/**
 * Validates a website draft for this clinic's package and returns the theme to
 * save. Shared by the owner's Settings > Site and the Control Panel editor.
 */
export function prepareSiteTheme(clinic: SiteClinic, draft: unknown): { ok: true; theme: Json } | { ok: false; message: string } {
  const normalized = normalizeSiteDraft(draft, clinic.plan_tier, clinic.max_doctors, clinic.max_branches);
  if (!normalized.ok) return { ok: false, message: normalized.error };

  const before = clinic.theme_config;
  if (!siteFeatures(clinic.plan_tier, clinic.max_doctors, clinic.max_branches).gallery) {
    // No Gallery page on this package (e.g. after a downgrade): keep the saved
    // photos untouched so they come back on an upgrade.
    const previous = before && typeof before === "object" && !Array.isArray(before) ? before.gallery : undefined;
    normalized.theme = { ...(normalized.theme as Record<string, Json>), gallery: Array.isArray(previous) ? previous : [] };
  }
  // 020: the privacy contact is saved from Settings > Privacy, not the site editor.
  const privacy = before && typeof before === "object" && !Array.isArray(before) ? before.privacy : undefined;
  if (privacy && typeof privacy === "object" && !Array.isArray(privacy)) {
    normalized.theme = { ...(normalized.theme as Record<string, Json>), privacy };
  }
  return { ok: true, theme: normalized.theme };
}

export async function saveSite(ctx: StaffContext, draft: unknown, now: Date): Promise<SettingsResult> {
  if (ctx.role !== "owner") return { ok: false, message: RPC_ERRORS.forbidden };
  const prepared = prepareSiteTheme(ctx.clinic, draft);
  if (!prepared.ok) return prepared;

  const before = ctx.clinic.theme_config;
  if (ctx.mode === "demo") {
    demoSetTheme(ctx.clinic.id, prepared.theme);
    await logAudit(ctx, "clinic.site_updated", "clinics", ctx.clinic.id, {}, now);
    await removeUnusedImages("demo", ctx.clinic.id, null, before, prepared.theme, now);
    return { ok: true, message: "Website saved. Changes are live now." };
  }
  const supabase = await db();
  const { error } = await supabase.rpc("update_clinic_site", {
    p_clinic_id: ctx.clinic.id,
    p_theme: prepared.theme,
  });
  if (error) return { ok: false, message: siteSaveError(error.message) };
  await removeUnusedImages("supabase", ctx.clinic.id, supabase.storage, before, prepared.theme, now);
  return { ok: true, message: "Website saved. Changes are live now." };
}

/** A friendly message for an update_clinic_site error (or the same codes raised elsewhere). */
export function siteSaveError(message: string): string {
  const known = Object.keys(RPC_ERRORS).find((code) => message.includes(code));
  return known ? RPC_ERRORS[known] : "The website could not be saved. Please try again.";
}

/** Uploads younger than this are left alone: they may belong to an editor that has not saved yet. */
const UNSAVED_UPLOAD_GRACE_MS = 60 * 60 * 1000;

function themeImages(theme: Json): Set<string> {
  const parsed = parseThemeConfig(theme);
  const urls = parsed.gallery.map((item) => item.url).filter((url): url is string => !!url);
  if (parsed.logoUrl) urls.push(parsed.logoUrl);
  return new Set(urls);
}

/**
 * After a save: deletes website images the clinic no longer uses (a removed or
 * replaced gallery photo or logo, at once) and uploads that were never saved
 * (after an hour). Only files under {clinic_id}/site/ are touched. Clean-up
 * failures never fail the save; the storage trigger frees the quota.
 */
export async function removeUnusedImages(
  mode: "supabase" | "demo",
  clinicId: string,
  storageClient: SiteStorage | null,
  before: Json,
  after: Json,
  now: Date,
) {
  try {
    const keep = themeImages(after);
    const dropped = [...themeImages(before)].filter((url) => !keep.has(url));

    if (mode === "demo") {
      const keepKeys = new Set([...keep].filter((url) => url.startsWith(DEMO_IMAGE_PREFIX)).map((url) => url.slice(DEMO_IMAGE_PREFIX.length)));
      const droppedKeys = new Set(dropped.filter((url) => url.startsWith(DEMO_IMAGE_PREFIX)).map((url) => url.slice(DEMO_IMAGE_PREFIX.length)));
      const stale = demoListImages(clinicId).filter(
        (image) => !keepKeys.has(image.key) && (droppedKeys.has(image.key) || now.getTime() - image.createdAt > UNSAVED_UPLOAD_GRACE_MS),
      );
      demoDeleteImages(clinicId, stale.map((image) => image.key));
      return;
    }

    if (!storageClient) return;
    const folder = `${clinicId}/site`;
    const storage = storageClient.from(PUBLIC_BUCKET);
    const pathOf = (url: string) => {
      const marker = `/storage/v1/object/public/${PUBLIC_BUCKET}/`;
      const at = url.indexOf(marker);
      const path = at >= 0 ? decodeURIComponent(url.slice(at + marker.length).split("?")[0]) : "";
      return path.startsWith(`${folder}/`) && !path.slice(folder.length + 1).includes("/") ? path : null;
    };
    const keepPaths = new Set([...keep].map(pathOf).filter((path): path is string => !!path));
    const remove = new Set(dropped.map(pathOf).filter((path): path is string => !!path && !keepPaths.has(path)));

    const { data: files } = await storage.list(folder, { limit: 1000 });
    for (const file of files ?? []) {
      const path = `${folder}/${file.name}`;
      const created = file.created_at ? Date.parse(file.created_at) : now.getTime();
      if (!keepPaths.has(path) && now.getTime() - created > UNSAVED_UPLOAD_GRACE_MS) remove.add(path);
    }
    if (remove.size) {
      const { error } = await storage.remove([...remove]);
      if (error) console.error("clinic-public clean-up failed:", error.message);
    }
  } catch (error) {
    console.error("clinic-public clean-up failed:", error);
  }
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
  const usage = await getUsage(ctx, now);
  return signImageUpload(ctx.mode, ctx.clinic.id, usage, ctx.mode === "demo" ? null : (await db()).storage, file, now);
}

/** The shared half of an image upload: checks the file and the storage quota, then signs the upload. */
export async function signImageUpload(
  mode: "supabase" | "demo",
  clinicId: string,
  usage: { used: number; quota: number },
  storageClient: SiteStorage | null,
  file: { size: number; type: string },
  now: Date,
): Promise<ImageUploadTarget> {
  const problem = checkImage(file);
  if (problem) return { ok: false, message: problem };
  if (usage.used + file.size > usage.quota) {
    return { ok: false, message: "Your clinic's storage is full. Remove photos or files, or ask VELTY Care about more storage." };
  }
  const headers = { "content-type": file.type, "x-upsert": "false", "cache-control": "max-age=31536000" };

  if (mode === "demo" || !storageClient) {
    const key = demoCreateImageUpload(clinicId, file.type, file.size, now);
    const url = `${DEMO_IMAGE_PREFIX}${key}`;
    return { ok: true, uploadUrl: url, headers, publicUrl: url };
  }

  // Path holds no names: {clinic_id}/site/{uuid}.{ext}
  const path = `${clinicId}/site/${crypto.randomUUID()}.${IMAGE_TYPES[file.type]}`;
  const storage = storageClient.from(PUBLIC_BUCKET);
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
