"use server";

import { revalidatePath } from "next/cache";

import { createImageUpload, saveSite, type ImageUploadTarget, type SettingsResult } from "@/lib/settings/data";
import { getStaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";

export async function saveSiteAction(draft: unknown): Promise<SettingsResult> {
  const ctx = await getStaffContext();
  if (!ctx) return { ok: false, message: "Please sign in again." };
  const result = await saveSite(ctx, draft, currentTime());
  if (result.ok) {
    revalidatePath("/app/settings/site");
    revalidatePath(`/sites/${ctx.clinic.slug}`, "layout");
  }
  return result;
}

export async function requestImageUploadAction(file: { size: number; type: string }): Promise<ImageUploadTarget> {
  const ctx = await getStaffContext();
  if (!ctx) return { ok: false, message: "Please sign in again." };
  return createImageUpload(ctx, { size: Number(file?.size), type: String(file?.type ?? "") }, currentTime());
}
