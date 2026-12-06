import { NextResponse, type NextRequest } from "next/server";

import { driveAvailability } from "@/lib/drive/backup";
import { encryptToken } from "@/lib/drive/crypto";
import { DRIVE_STATE_COOKIE, ROOT_FOLDER_NAME, createFolder, exchangeCode, revokeToken } from "@/lib/drive/google";
import { logAudit } from "@/lib/staff/audit";
import { getStaffContext } from "@/lib/staff/context";
import { createAdminClient } from "@/lib/supabase/admin";
import { currentTime } from "@/lib/time";

/** GET /api/drive/callback — Google sends the owner back here after consent. */
export async function GET(request: NextRequest) {
  const settings = new URL("/app/settings/backup", request.url);
  const fail = (reason: string) => {
    settings.searchParams.set("drive", reason);
    const response = NextResponse.redirect(settings, 303);
    response.cookies.delete({ name: DRIVE_STATE_COOKIE, path: "/api/drive" });
    return response;
  };

  const [state, clinicId] = (request.cookies.get(DRIVE_STATE_COOKIE)?.value ?? "").split(".");
  const params = request.nextUrl.searchParams;
  if (!state || params.get("state") !== state) return fail("error");
  if (params.get("error")) return fail("cancelled");
  const code = params.get("code");
  if (!code) return fail("error");

  const ctx = await getStaffContext();
  if (!ctx || ctx.mode !== "supabase" || ctx.role !== "owner" || ctx.clinic.id !== clinicId) return fail("error");
  if (driveAvailability(ctx).state !== "ready") return fail("error");

  let tokens;
  try {
    tokens = await exchangeCode(code);
  } catch (error) {
    console.error("drive token exchange failed:", error instanceof Error ? error.message : error);
    return fail(error instanceof Error && error.message === "scope_not_granted" ? "scope" : "error");
  }

  try {
    const rootFolderId = await createFolder(tokens.accessToken, ROOT_FOLDER_NAME);
    const admin = createAdminClient();
    const { error } = await admin.from("clinic_drive_connections").upsert({
      clinic_id: ctx.clinic.id,
      google_email: tokens.email,
      refresh_token_enc: encryptToken(tokens.refreshToken),
      root_folder_id: rootFolderId,
      connected_by: ctx.userId,
      connected_at: currentTime().toISOString(),
      last_run_at: null,
      last_run_status: null,
      last_error: null,
    });
    if (error) throw new Error(error.message);
    // A new folder means everything is backed up again from the start.
    await admin.from("drive_backup_items").delete().eq("clinic_id", ctx.clinic.id);
    await admin.from("drive_folders").delete().eq("clinic_id", ctx.clinic.id);
  } catch (error) {
    console.error("drive connect failed:", error instanceof Error ? error.message : error);
    await revokeToken(tokens.refreshToken);
    return fail("error");
  }

  await logAudit(ctx, "drive.connected", "clinics", ctx.clinic.id, { google_email: tokens.email }, currentTime());
  settings.searchParams.set("drive", "connected");
  const response = NextResponse.redirect(settings, 303);
  response.cookies.delete({ name: DRIVE_STATE_COOKIE, path: "/api/drive" });
  return response;
}
