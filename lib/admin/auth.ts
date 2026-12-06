import "server-only";

import { cache } from "react";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { DEMO_STAFF_COOKIE, DEMO_STAFF_USER_ID, hasDemoStaffSession } from "@/lib/staff/session";
import { createClient } from "@/lib/supabase/server";

export type PlatformAdmin = { mode: "supabase" | "demo"; userId: string };

/**
 * The signed-in platform admin (the agency running ClinicSuite), or null.
 * Supabase: a row in platform_admins, checked with is_platform_admin().
 * Demo mode: the demo login is the platform admin.
 */
export const getPlatformAdmin = cache(async (): Promise<PlatformAdmin | null> => {
  const cookieStore = await cookies();
  await io();
  if (hasDemoStaffSession(cookieStore.get(DEMO_STAFF_COOKIE)?.value)) {
    return { mode: "demo", userId: DEMO_STAFF_USER_ID };
  }
  const supabase = await createClient();
  if (!supabase) return null;
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims?.sub;
  if (!userId) return null;
  const { data: isAdmin } = await supabase.rpc("is_platform_admin");
  return isAdmin ? { mode: "supabase", userId } : null;
});

/** For /admin pages: the admin, or a redirect (sign in, or back to the clinic app). */
export async function requirePlatformAdmin(): Promise<PlatformAdmin> {
  const admin = await getPlatformAdmin();
  if (!admin) redirect("/app");
  return admin;
}
