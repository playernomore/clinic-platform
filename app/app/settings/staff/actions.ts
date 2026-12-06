"use server";

import { revalidatePath } from "next/cache";

import { parseEmail, parseRole, INVITE_ROLES } from "@/lib/admin/validate";
import { inviteStaff, updateStaff, type SettingsResult } from "@/lib/settings/data";
import { getStaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";

export type StaffFormState = { status: "idle" | "ok" | "error"; message?: string; at?: number };

export async function inviteStaffAction(_prev: StaffFormState, form: FormData): Promise<StaffFormState> {
  const ctx = await getStaffContext();
  if (!ctx) return { status: "error", message: "Please sign in again." };
  const email = parseEmail(form.get("email"));
  const role = parseRole(form.get("role"), INVITE_ROLES);
  if (!email.ok) return { status: "error", message: email.error, at: Date.now() };
  if (!role.ok) return { status: "error", message: role.error, at: Date.now() };
  const result = await inviteStaff(ctx, email.value, role.value, currentTime());
  revalidatePath("/app/settings/staff");
  return { status: result.ok ? "ok" : "error", message: result.message, at: Date.now() };
}

export async function updateStaffAction(
  memberId: string,
  patch: { role?: string; is_active?: boolean },
): Promise<SettingsResult> {
  const ctx = await getStaffContext();
  if (!ctx) return { ok: false, message: "Please sign in again." };
  const clean: { role?: "owner" | "doctor" | "secretary"; is_active?: boolean } = {};
  if (patch.role !== undefined) {
    const role = parseRole(patch.role);
    if (!role.ok) return { ok: false, message: role.error };
    clean.role = role.value;
  }
  if (typeof patch.is_active === "boolean") clean.is_active = patch.is_active;
  if (!Object.keys(clean).length) return { ok: false, message: "Nothing to change." };
  const result = await updateStaff(ctx, String(memberId), clean, currentTime());
  revalidatePath("/app/settings/staff");
  return result;
}
