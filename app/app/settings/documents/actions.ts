"use server";

import { revalidatePath } from "next/cache";

import { isUuid } from "@/lib/records/rules";
import { saveDoctorProfile, saveRxDetails, type DocumentsResult } from "@/lib/settings/documents";
import { getStaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";

export type DocumentsFormState = { status: "idle" } | (DocumentsResult & { status: "done"; at: number });

const text = (form: FormData, key: string) => String(form.get(key) ?? "");

export async function saveProfileAction(_prev: DocumentsFormState, form: FormData): Promise<DocumentsFormState> {
  const ctx = await getStaffContext();
  const memberId = text(form, "memberId");
  if (!ctx || !isUuid(memberId)) return { status: "done", ok: false, message: "Please sign in again.", at: Date.now() };
  const result = await saveDoctorProfile(
    ctx,
    memberId,
    {
      displayName: text(form, "displayName"),
      prcNumber: text(form, "prcNumber"),
      ptrNumber: text(form, "ptrNumber"),
      s2Number: text(form, "s2Number"),
      specialty: text(form, "specialty"),
    },
    currentTime(),
  );
  revalidatePath("/app/settings/documents");
  return { status: "done", ...result, at: Date.now() };
}

export async function saveRxDetailsAction(_prev: DocumentsFormState, form: FormData): Promise<DocumentsFormState> {
  const ctx = await getStaffContext();
  if (!ctx) return { status: "done", ok: false, message: "Please sign in again.", at: Date.now() };
  const result = await saveRxDetails(ctx, text(form, "address"), text(form, "phone"), currentTime());
  revalidatePath("/app/settings/documents");
  return { status: "done", ...result, at: Date.now() };
}
