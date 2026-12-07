"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { DEMO_ADMIN_COOKIE, DEMO_ADMIN_VALUE, safeAdminNext } from "@/lib/admin/session";
import { isDemoStaffEnabled } from "@/lib/staff/session";
import { createClient } from "@/lib/supabase/server";

export type AdminLoginState = { error: string | null };

const NOT_STAFF = "This account is not a VELTY Solutions staff account.";

/**
 * VELTY staff sign-in. Signs in with Supabase, then requires a platform_admins
 * row (is_platform_admin). Anyone else, clinic owners included, is signed
 * straight back out and stays on this page.
 */
export async function adminSignIn(_prev: AdminLoginState, formData: FormData): Promise<AdminLoginState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { error: "Enter your email and password." };

  const supabase = await createClient();
  if (!supabase) {
    return { error: "Sign-in is unavailable: Supabase is not configured for this environment." };
  }

  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { error: "Incorrect email or password." };

  const { data: isAdmin } = await supabase.rpc("is_platform_admin");
  if (!isAdmin) {
    await supabase.auth.signOut();
    return { error: NOT_STAFF };
  }

  redirect(safeAdminNext(formData.get("next")));
}

/** Demo mode only (no Supabase): open the control center with demo data. */
export async function enterAdminDemo(formData: FormData): Promise<void> {
  if (!isDemoStaffEnabled()) redirect("/admin/login");
  const cookieStore = await cookies();
  cookieStore.set(DEMO_ADMIN_COOKIE, DEMO_ADMIN_VALUE, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    maxAge: 60 * 60 * 8,
  });
  redirect(safeAdminNext(formData.get("next")));
}
