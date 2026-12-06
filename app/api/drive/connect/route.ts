import { NextResponse, type NextRequest } from "next/server";

import { demoDriveConnect } from "@/lib/demo/staff-store";
import { driveAvailability } from "@/lib/drive/backup";
import { DRIVE_STATE_COOKIE, authUrl } from "@/lib/drive/google";
import { getStaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";


/** POST /api/drive/connect — owner starts the Google consent screen (drive.file only). */
export async function POST(request: NextRequest) {
  const settings = new URL("/app/settings/backup", request.url);
  const ctx = await getStaffContext();
  if (!ctx || ctx.role !== "owner") return NextResponse.redirect(settings, 303);
  const availability = driveAvailability(ctx);
  if (availability.state !== "ready") return NextResponse.redirect(settings, 303);

  if (ctx.mode === "demo") {
    demoDriveConnect(ctx.clinic.id, true, currentTime());
    settings.searchParams.set("drive", "connected");
    return NextResponse.redirect(settings, 303);
  }

  const state = crypto.randomUUID();
  const url = authUrl(state);
  if (!url) return NextResponse.redirect(settings, 303);
  const response = NextResponse.redirect(url, 303);
  response.cookies.set(DRIVE_STATE_COOKIE, `${state}.${ctx.clinic.id}`, {
    httpOnly: true,
    secure: request.nextUrl.protocol === "https:",
    sameSite: "lax",
    path: "/api/drive",
    maxAge: 600,
  });
  return response;
}
