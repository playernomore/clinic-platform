import "server-only";

import { cookies } from "next/headers";

import { demoCounts } from "@/lib/demo/staff-store";
import type { StaffContext } from "@/lib/staff/context";
import { createClient } from "@/lib/supabase/server";
import { currentTime } from "@/lib/time";

import { SETUP_HIDDEN_COOKIE, hiddenClinicIds, setupProgress, type SetupProgress } from "./steps";

/** Whether the clinic has any appointment yet (walk-in or online booking). */
async function appointmentCount(ctx: StaffContext): Promise<number> {
  if (ctx.mode === "demo") return demoCounts(ctx.clinic.id, currentTime()).appointmentsTotal;
  const supabase = await createClient();
  if (!supabase) return 0;
  const { count } = await supabase
    .from("appointments")
    .select("id", { count: "exact", head: true })
    .eq("clinic_id", ctx.clinic.id)
    .limit(1);
  return count ?? 0;
}

export async function getSetupProgress(ctx: StaffContext): Promise<SetupProgress> {
  return setupProgress(ctx.theme, await appointmentCount(ctx));
}

/** True when the owner hid the setup checklist on this device. */
export async function isSetupHidden(ctx: StaffContext): Promise<boolean> {
  const cookieStore = await cookies();
  return hiddenClinicIds(cookieStore.get(SETUP_HIDDEN_COOKIE)?.value).includes(ctx.clinic.id);
}

export async function setSetupHidden(ctx: StaffContext, hidden: boolean): Promise<void> {
  const cookieStore = await cookies();
  const ids = new Set(hiddenClinicIds(cookieStore.get(SETUP_HIDDEN_COOKIE)?.value));
  if (hidden) ids.add(ctx.clinic.id);
  else ids.delete(ctx.clinic.id);
  cookieStore.set(SETUP_HIDDEN_COOKIE, [...ids].slice(-20).join("."), {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 365,
  });
}
