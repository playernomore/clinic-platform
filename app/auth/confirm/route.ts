import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";

import { RESET_PATHS, audienceForNext } from "@/lib/auth/password";
import { createClient } from "@/lib/supabase/server";

const OTP_TYPES: EmailOtpType[] = ["recovery", "invite", "magiclink", "signup", "email", "email_change"];

/**
 * Landing point for password-reset, invite and trial sign-up emails. Handles both link
 * styles Supabase can send:
 *  - ?code=…               (PKCE, the default for resets asked from our pages)
 *  - ?token_hash=…&type=…  (email templates using {{ .TokenHash }}; works on any device)
 * Anything else (e.g. an invite whose tokens sit in the #fragment, which the
 * server never sees) goes on to the new-password page, whose form reads it.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  // Free-trial sign-up confirmations (021) land in the clinic app.
  const signup = searchParams.get("next") === RESET_PATHS.clinic.home;
  const audience = audienceForNext(searchParams.get("next")) ?? "clinic";
  const paths = RESET_PATHS[audience];
  // New trial owners start with the setup wizard.
  const onward = new URL(signup ? "/app/setup?welcome=trial" : paths.newPassword, request.url);
  const expired = new URL(`${paths.login}?error=${signup ? "signup" : "link"}`, request.url);

  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;

  if (searchParams.get("error") || searchParams.get("error_code")) return NextResponse.redirect(expired);
  if (!code && !tokenHash) return NextResponse.redirect(onward);

  const supabase = await createClient();
  if (!supabase) return NextResponse.redirect(expired);

  const { error } = code
    ? await supabase.auth.exchangeCodeForSession(code)
    : type && OTP_TYPES.includes(type)
      ? await supabase.auth.verifyOtp({ type, token_hash: tokenHash! })
      : { error: new Error("bad link type") };

  return NextResponse.redirect(error ? expired : onward);
}
