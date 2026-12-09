"use server";

import { revalidatePath } from "next/cache";

import { savePrivacyContact, type PrivacyResult } from "@/lib/settings/privacy";
import { getStaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";

export type PrivacyFormState = { status: "idle" } | (PrivacyResult & { status: "done"; at: number });

export async function savePrivacyAction(_prev: PrivacyFormState, form: FormData): Promise<PrivacyFormState> {
  const ctx = await getStaffContext();
  if (!ctx) return { status: "done", ok: false, message: "Please sign in again.", at: Date.now() };
  const text = (key: string) => String(form.get(key) ?? "").slice(0, 300);
  const result = await savePrivacyContact(
    ctx,
    { dpoName: text("dpoName"), dpoEmail: text("dpoEmail"), dpoPhone: text("dpoPhone") },
    currentTime(),
  );
  revalidatePath("/app/settings/privacy");
  return { status: "done", ...result, at: Date.now() };
}
