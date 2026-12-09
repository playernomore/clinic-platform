import { NextResponse, type NextRequest } from "next/server";

import { runAllDriveBackups } from "@/lib/drive/backup";
import { googleConfig } from "@/lib/drive/google";

export const maxDuration = 60;

/**
 * Daily Google Drive backup for every connected Package B/C clinic
 * (Cloudflare cron trigger in wrangler.jsonc / worker.ts), sent with `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new NextResponse("Unauthorized", { status: 401 });
  }
  if (!googleConfig()) return NextResponse.json({ skipped: "google_not_configured" });
  const result = await runAllDriveBackups(50000);
  return NextResponse.json(result);
}
