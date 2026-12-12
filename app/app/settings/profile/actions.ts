"use server";

import { revalidatePath } from "next/cache";

import { saveStaffProfile, uploadStaffPhoto, type ProfileResult } from "@/lib/settings/profiles";
import { getStaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";

/** 033: save a staff profile (the owner for anyone, or the person for themself). */
export async function saveProfileAction(memberId: string, form: FormData): Promise<ProfileResult> {
  const ctx = await getStaffContext();
  if (!ctx) return { ok: false, message: "Please sign in again." };
  const text = (key: string) => String(form.get(key) ?? "");
  const result = await saveStaffProfile(
    ctx,
    String(memberId),
    {
      displayName: text("displayName"),
      contactEmail: text("contactEmail"),
      mobile: text("mobile"),
      homeAddress: text("homeAddress"),
      birthday: text("birthday"),
      consent: form.get("consent") === "on",
    },
  );
  revalidatePath("/app/settings/profile");
  revalidatePath("/app/settings/staff");
  return result;
}

export async function uploadPhotoAction(memberId: string, form: FormData): Promise<ProfileResult> {
  const ctx = await getStaffContext();
  if (!ctx) return { ok: false, message: "Please sign in again." };
  const file = form.get("photo");
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Choose a photo first." };
  const result = await uploadStaffPhoto(ctx, String(memberId), file, currentTime());
  revalidatePath("/app/settings/profile");
  revalidatePath("/app/settings/staff");
  return result;
}
