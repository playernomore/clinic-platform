"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { DEMO_SLUGS } from "@/lib/plans";
import {
  DEMO_OWNER_EMAILS,
  DEMO_STAFF_COOKIE,
  DEMO_STAFF_VALUE,
  isDemoSignInEnabled,
  isDemoStaffEnabled,
} from "@/lib/staff/session";
import { createClient } from "@/lib/supabase/server";
import { DEMO_COOKIE } from "@/lib/tenant";

export type LoginState = { error: string | null };

/** Only allow same-site relative redirects, e.g. "/app/queue". */
function safeNextPath(value: FormDataEntryValue | null): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) {
    return "/app";
  }
  return value;
}

export async function signIn(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { error: "Enter your email and password." };

  const supabase = await createClient();
  if (!supabase) {
    return { error: "Sign-in is unavailable: Supabase is not configured for this environment." };
  }

  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { error: "Incorrect email or password." };

  redirect(safeNextPath(formData.get("next")));
}

/**
 * Demo mode only (no Supabase configured): open /app as the demo owner of a
 * package, backed by the in-memory demo store. Does nothing otherwise.
 */
export async function enterDemo(formData: FormData): Promise<void> {
  if (!isDemoStaffEnabled()) redirect("/login");
  const tier = formData.get("tier");
  const slug = tier === "A" || tier === "B" || tier === "C" ? DEMO_SLUGS[tier] : DEMO_SLUGS.A;

  const cookieStore = await cookies();
  const options = { path: "/", httpOnly: true, sameSite: "lax" as const, maxAge: 60 * 60 * 8 };
  cookieStore.set(DEMO_STAFF_COOKIE, DEMO_STAFF_VALUE, options);
  cookieStore.set(DEMO_COOKIE, slug, options);
  redirect(safeNextPath(formData.get("next")));
}

/**
 * Hosted demo only (Supabase configured, demo mode on, DEMO_LOGIN_PASSWORD
 * set): sign in as the seeded demo owner of a package. Does nothing otherwise.
 */
export async function demoSignIn(formData: FormData): Promise<void> {
  const password = process.env.DEMO_LOGIN_PASSWORD;
  if (!isDemoSignInEnabled() || !password) redirect("/login");
  const tier = formData.get("tier");
  const email = tier === "A" || tier === "B" || tier === "C" ? DEMO_OWNER_EMAILS[tier] : DEMO_OWNER_EMAILS.A;

  const supabase = await createClient();
  if (!supabase) redirect("/login");
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) redirect("/login?demo_error=1");

  redirect(safeNextPath(formData.get("next")));
}
