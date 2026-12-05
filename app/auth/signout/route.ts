import { NextResponse, type NextRequest } from "next/server";

import { DEMO_STAFF_COOKIE } from "@/lib/staff/session";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  await supabase?.auth.signOut();
  const response = NextResponse.redirect(new URL("/login", request.url), { status: 303 });
  response.cookies.delete(DEMO_STAFF_COOKIE);
  return response;
}
