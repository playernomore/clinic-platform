import { NextResponse, type NextRequest } from "next/server";

import { ADMIN_LOGIN_PATH, DEMO_ADMIN_COOKIE } from "@/lib/admin/session";
import { DEMO_STAFF_COOKIE } from "@/lib/staff/session";
import { createClient } from "@/lib/supabase/server";

/**
 * Sign out. The clinic app posts here and returns to /login; the VELTY
 * control center posts `to=admin` and returns to /admin/login. Each clears
 * only its own demo cookie.
 */
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null);
  const toAdmin = form?.get("to") === "admin";

  const supabase = await createClient();
  await supabase?.auth.signOut();
  const target = toAdmin ? ADMIN_LOGIN_PATH : "/login";
  const response = NextResponse.redirect(new URL(target, request.url), { status: 303 });
  response.cookies.delete(toAdmin ? DEMO_ADMIN_COOKIE : DEMO_STAFF_COOKIE);
  return response;
}
