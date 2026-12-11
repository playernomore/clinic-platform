"use server";

import { revalidatePath } from "next/cache";

import { getPlatformAdmin } from "@/lib/admin/auth";
import { demoClinicById } from "@/lib/demo/clinic-registry";
import { adminCreateImageUpload, adminSaveSite } from "@/lib/admin/site";
import type { ImageUploadTarget, SettingsResult } from "@/lib/settings/data";
import { createAdminClient } from "@/lib/supabase/admin";
import { currentTime } from "@/lib/time";

const DENIED = "Only VELTY staff can edit a clinic's website here. Please sign in again.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Bound to one clinic by the page: adminSaveSiteAction.bind(null, clinicId). */
export async function adminSaveSiteAction(clinicId: string, draft: unknown): Promise<SettingsResult> {
  const admin = await getPlatformAdmin();
  if (!admin) return { ok: false, message: DENIED };
  if (typeof clinicId !== "string" || !UUID.test(clinicId)) return { ok: false, message: "Unknown clinic." };
  const result = await adminSaveSite(admin, clinicId, draft, currentTime());
  if (result.ok) {
    revalidatePath(`/admin/clinics/${clinicId}`);
    revalidatePath(`/admin/clinics/${clinicId}/site`);
    const slug = await clinicSlug(admin.mode, clinicId);
    if (slug) revalidatePath(`/sites/${slug}`, "layout");
  }
  return result;
}

export async function adminRequestImageUploadAction(
  clinicId: string,
  file: { size: number; type: string },
): Promise<ImageUploadTarget> {
  const admin = await getPlatformAdmin();
  if (!admin) return { ok: false, message: DENIED };
  if (typeof clinicId !== "string" || !UUID.test(clinicId)) return { ok: false, message: "Unknown clinic." };
  return adminCreateImageUpload(admin, clinicId, { size: Number(file?.size), type: String(file?.type ?? "") }, currentTime());
}

async function clinicSlug(mode: "supabase" | "demo", clinicId: string): Promise<string | null> {
  if (mode === "demo") {
    return demoClinicById(clinicId)?.slug ?? null;
  }
  const { data } = await createAdminClient().from("clinics").select("slug").eq("id", clinicId).maybeSingle();
  return data?.slug ?? null;
}
