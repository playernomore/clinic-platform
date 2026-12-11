import "server-only";

import { cache } from "react";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { ADMIN_LOGIN_PATH, DEMO_ADMIN_COOKIE, DEMO_ADMIN_USER_ID, hasDemoAdminSession } from "@/lib/admin/session";
import { createClient } from "@/lib/supabase/server";

export type PlatformAdmin = { mode: "supabase" | "demo"; userId: string; email?: string };

/**
 * The signed-in platform admin (the agency running VELTY Care), or null.
 * Supabase: a row in platform_admins, checked with is_platform_admin().
 * Demo mode: the separate demo VELTY staff entry on /admin/login (never the
 * clinic demo login).
 */
export const getPlatformAdmin = cache(async (): Promise<PlatformAdmin | null> => {
  const cookieStore = await cookies();
  await io();
  if (hasDemoAdminSession(cookieStore.get(DEMO_ADMIN_COOKIE)?.value)) {
    return { mode: "demo", userId: DEMO_ADMIN_USER_ID };
  }
  const supabase = await createClient();
  if (!supabase) return null;
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims?.sub;
  if (!userId) return null;
  const { data: isAdmin } = await supabase.rpc("is_platform_admin");
  const email = typeof claimsData?.claims?.email === "string" ? claimsData.claims.email : undefined;
  return isAdmin ? { mode: "supabase", userId, email } : null;
});

/** For /admin pages: the admin, or a redirect to the VELTY staff sign-in. */
export async function requirePlatformAdmin(): Promise<PlatformAdmin> {
  const admin = await getPlatformAdmin();
  if (!admin) redirect(`${ADMIN_LOGIN_PATH}?denied=1`);
  return admin;
}
