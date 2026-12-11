import { NextResponse, type NextRequest } from "next/server";

import { isSupabaseConfigured } from "@/lib/supabase/env";
import { runBillingLifecycle } from "@/lib/subscription/lifecycle";

export const maxDuration = 60;

/**
 * Daily billing run, 9 AM Manila (Cloudflare cron trigger in wrangler.jsonc /
 * worker.ts, 01:00 UTC), sent with `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new NextResponse("Unauthorized", { status: 401 });
  }
  // The demo Worker has no database: nothing to bill.
  if (!isSupabaseConfigured()) return NextResponse.json({ skipped: "no_database" });
  try {
    return NextResponse.json(await runBillingLifecycle(new Date()));
  } catch (error) {
    console.error("billing run failed:", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "billing_run_failed" }, { status: 500 });
  }
}
