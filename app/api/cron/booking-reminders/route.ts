import { NextResponse, type NextRequest } from "next/server";

import { runDueReminders } from "@/lib/notify/reminders";

export const maxDuration = 60;

/**
 * Day-before booking reminders, daily at 6 PM Manila (Cloudflare cron
 * trigger in wrangler.jsonc / worker.ts, 10:00 UTC), sent with `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new NextResponse("Unauthorized", { status: 401 });
  }
  try {
    return NextResponse.json(await runDueReminders(new Date()));
  } catch (error) {
    console.error("booking reminders failed:", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "reminder_run_failed" }, { status: 500 });
  }
}
