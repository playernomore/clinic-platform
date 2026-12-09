"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import {
  LINK_EXPIRED_MESSAGE,
  RESET_PATHS,
  checkNewPassword,
  isDemoAccountEmail,
  type ResetAudience,
} from "./password";

export type ForgotState = { sent: boolean; error: string | null };
export type NewPasswordState = { error: string | null };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The address the reset email should point back to: this site. */
async function siteOrigin(): Promise<string | null> {
  const headerStore = await headers();
  const origin = headerStore.get("origin");
  if (origin && /^https?:\/\/[^/]+$/.test(origin)) return origin;
  return process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ?? null;
}

/**
 * Sends a reset link. Always answers "sent" for a well-formed email, so the
 * page never reveals which emails have an account. Supabase rate-limits the
 * emails itself.
 */
export async function requestPasswordReset(
  audience: ResetAudience,
  _prev: ForgotState,
  formData: FormData,
): Promise<ForgotState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!EMAIL_PATTERN.test(email)) return { sent: false, error: "Enter a valid email address." };

  const supabase = await createClient();
  if (!supabase) return { sent: false, error: "Password reset is not available in the demo." };
  if (isDemoAccountEmail(email)) return { sent: true, error: null };

  const origin = await siteOrigin();
  const next = RESET_PATHS[audience].newPassword;
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: origin ? `${origin}/auth/confirm?next=${encodeURIComponent(next)}` : undefined,
  });
  if (error) console.error("[password-reset] request failed:", error.status, error.code);
  return { sent: true, error: null };
}

/**
 * Saves the new password for the person the reset (or invite) link signed in,
 * then opens their app. VELTY staff must still be platform admins.
 */
export async function updatePassword(
  audience: ResetAudience,
  _prev: NewPasswordState,
  formData: FormData,
): Promise<NewPasswordState> {
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  const problem = checkNewPassword(password, confirm);
  if (problem) return { error: problem };

  const supabase = await createClient();
  if (!supabase) return { error: "Password reset is not available in the demo." };

  const { data: claimsData } = await supabase.auth.getClaims();
  const email = claimsData?.claims?.email;
  if (!claimsData?.claims?.sub) return { error: LINK_EXPIRED_MESSAGE };
  if (typeof email === "string" && isDemoAccountEmail(email)) {
    return { error: "The shared demo accounts can't change their password." };
  }

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    if (error.code === "same_password") return { error: "Choose a password you haven't used here before." };
    if (error.code === "weak_password") return { error: "That password is too weak. Try a longer one." };
    return { error: "The password could not be saved. Request a new link and try again." };
  }

  if (audience === "admin") {
    const { data: isAdmin } = await supabase.rpc("is_platform_admin");
    if (!isAdmin) {
      await supabase.auth.signOut();
      redirect(`${RESET_PATHS.admin.login}?reset=1&denied=1`);
    }
  }
  redirect(RESET_PATHS[audience].home);
}
