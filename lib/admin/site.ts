import "server-only";

import { demoClinicById, demoSetTheme } from "@/lib/demo/clinic-registry";
import { demoUsedBytes } from "@/lib/demo/staff-store";
import {
  prepareSiteTheme,
  removeUnusedImages,
  signImageUpload,
  type ImageUploadTarget,
  type SettingsResult,
  type SiteClinic,
} from "@/lib/settings/data";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/types/database";
import type { PlatformAdmin } from "./auth";
import { audit } from "./data";

/**
 * VELTY staff editing a clinic's website from the Control Panel. Same editor
 * and the same checks as the owner's Settings > Site (prepareSiteTheme), but
 * written with the service role after requirePlatformAdmin(). Every save
 * leaves an admin.site_updated row in the clinic's audit log with the staff
 * member's email, so the owner can see who changed what.
 */

/** Same cap as update_clinic_site() (014). */
const MAX_THEME_BYTES = 65536;

const SITE_COLUMNS = "id, plan_tier, max_doctors, max_branches, theme_config, storage_used_bytes, storage_quota_bytes";

async function loadClinic(admin: PlatformAdmin, clinicId: string, now: Date): Promise<SiteClinic | null> {
  if (admin.mode === "demo") {
    const clinic = demoClinicById(clinicId);
    return clinic ? { ...clinic, storage_used_bytes: demoUsedBytes(clinicId, now) } : null;
  }
  const { data } = await createAdminClient().from("clinics").select(SITE_COLUMNS).eq("id", clinicId).maybeSingle();
  return data;
}

function count(theme: Json, key: string): number {
  const value = theme && typeof theme === "object" && !Array.isArray(theme) ? theme[key] : undefined;
  return Array.isArray(value) ? value.length : 0;
}

export async function adminSaveSite(admin: PlatformAdmin, clinicId: string, draft: unknown, now: Date): Promise<SettingsResult> {
  const clinic = await loadClinic(admin, clinicId, now);
  if (!clinic) return { ok: false, message: "That clinic no longer exists." };
  const prepared = prepareSiteTheme(clinic, draft);
  if (!prepared.ok) return prepared;
  if (new TextEncoder().encode(JSON.stringify(prepared.theme)).length > MAX_THEME_BYTES) {
    return { ok: false, message: "The website content is too long. Shorten the about text or bios." };
  }

  const details: Record<string, Json> = {
    by: admin.email ?? "VELTY staff",
    via: "control_panel",
    branches: count(prepared.theme, "branches"),
    doctors: count(prepared.theme, "doctors"),
    gallery: count(prepared.theme, "gallery"),
  };

  if (admin.mode === "demo") {
    demoSetTheme(clinicId, prepared.theme);
    await audit(admin, clinicId, "admin.site_updated", details, now);
    await removeUnusedImages("demo", clinicId, null, clinic.theme_config, prepared.theme, now);
    return { ok: true, message: "Website saved. Changes are live now." };
  }

  const db = createAdminClient();
  const { error } = await db.from("clinics").update({ theme_config: prepared.theme }).eq("id", clinicId);
  if (error) {
    console.error("admin site save failed:", error.message);
    return { ok: false, message: "The website could not be saved. Please try again." };
  }
  await audit(admin, clinicId, "admin.site_updated", details, now);
  await removeUnusedImages("supabase", clinicId, db.storage, clinic.theme_config, prepared.theme, now);
  return { ok: true, message: "Website saved. Changes are live now." };
}

export async function adminCreateImageUpload(
  admin: PlatformAdmin,
  clinicId: string,
  file: { size: number; type: string },
  now: Date,
): Promise<ImageUploadTarget> {
  const clinic = await loadClinic(admin, clinicId, now);
  if (!clinic) return { ok: false, message: "That clinic no longer exists." };
  const usage = { used: clinic.storage_used_bytes, quota: clinic.storage_quota_bytes };
  return signImageUpload(admin.mode, clinicId, usage, admin.mode === "demo" ? null : createAdminClient().storage, file, now);
}

export async function getSiteClinic(admin: PlatformAdmin, clinicId: string, now: Date) {
  return loadClinic(admin, clinicId, now);
}
