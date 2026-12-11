"use server";

import { revalidatePath } from "next/cache";

import { saveSite } from "@/lib/settings/data";
import { draftFromTheme } from "@/lib/settings/site";
import { setSetupHidden } from "@/lib/setup/data";
import { getStaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";

export type SetupResult = { ok: true } | { ok: false; message: string };

const SIGNED_OUT: SetupResult = { ok: false, message: "Please sign in again." };
const OWNER_ONLY: SetupResult = { ok: false, message: "Only the clinic owner can set up the clinic." };

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function revalidate(slug: string) {
  revalidatePath("/app", "layout");
  revalidatePath(`/sites/${slug}`, "layout");
}

/** Step 1: phone, email and address on the website and the main branch. */
export async function saveClinicDetailsAction(input: {
  specialty?: string;
  phone?: string;
  email?: string;
  address?: string;
  city?: string;
}): Promise<SetupResult> {
  const ctx = await getStaffContext();
  if (!ctx) return SIGNED_OUT;
  if (ctx.role !== "owner") return OWNER_ONLY;

  const phone = text(input.phone, 40);
  const address = text(input.address, 200);
  if (!phone) return { ok: false, message: "Enter the clinic's phone or mobile number." };
  if (!address) return { ok: false, message: "Enter the clinic's address." };

  const draft = draftFromTheme(ctx.theme);
  draft.specialty = text(input.specialty, 80);
  draft.phone = phone;
  draft.email = text(input.email, 254);
  draft.address = address;
  draft.city = text(input.city, 80);
  // The starter branch is the clinic's main location: keep it in step.
  if (draft.branches.length === 1) {
    draft.branches[0] = { ...draft.branches[0], address, phone: draft.branches[0].phone || phone };
  }
  const result = await saveSite(ctx, draft, currentTime());
  if (!result.ok) return { ok: false, message: result.message };
  revalidate(ctx.clinic.slug);
  return { ok: true };
}

/** Step 2: the first doctor and the clinic's weekly hours. */
export async function saveScheduleAction(input: {
  doctorName?: string;
  doctorTitle?: string;
  slotMinutes?: number;
  /** Omitted = keep the clinic's current hours. */
  hours?: { days: number[]; open: string; close: string } | null;
}): Promise<SetupResult> {
  const ctx = await getStaffContext();
  if (!ctx) return SIGNED_OUT;
  if (ctx.role !== "owner") return OWNER_ONLY;

  const doctorName = text(input.doctorName, 80);
  if (doctorName.length < 2) return { ok: false, message: "Enter the doctor's name, for example Dr. Maria Santos." };

  const draft = draftFromTheme(ctx.theme);
  const title = text(input.doctorTitle, 80);
  if (draft.doctors.length) {
    draft.doctors[0] = { ...draft.doctors[0], name: doctorName, title };
  } else {
    draft.doctors.push({ id: "", name: doctorName, title, bio: "", branches: [], maxDaily: "" });
  }
  if (typeof input.slotMinutes === "number") draft.slotMinutes = input.slotMinutes;

  if (input.hours) {
    const days = [...new Set(Array.isArray(input.hours.days) ? input.hours.days : [])].filter(
      (day) => Number.isInteger(day) && day >= 0 && day <= 6,
    );
    if (!days.length) return { ok: false, message: "Pick at least one day the clinic is open." };
    const open = String(input.hours.open ?? "");
    const close = String(input.hours.close ?? "");
    draft.schedule = days.map((day) => ({ day, open, close }));
  }

  const result = await saveSite(ctx, draft, currentTime());
  if (!result.ok) return { ok: false, message: result.message };
  revalidate(ctx.clinic.slug);
  return { ok: true };
}

/** Hides or shows the setup checklist on the dashboard (this device). */
export async function setSetupHiddenAction(hidden: boolean): Promise<void> {
  const ctx = await getStaffContext();
  if (!ctx) return;
  await setSetupHidden(ctx, hidden === true);
  revalidatePath("/app");
}
