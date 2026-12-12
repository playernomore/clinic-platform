import { NextResponse, type NextRequest } from "next/server";

import { isSupabaseConfigured } from "@/lib/supabase/env";
import { runErpTrialReminders } from "@/lib/erp/reminders";
import { syncAllPayments } from "@/lib/subscription/core-sync";
import { runBillingLifecycle } from "@/lib/subscription/lifecycle";

export const maxDuration = 60;

/**
 * Daily billing run, 9 AM Manila (Cloudflare cron trigger in wrangler.jsonc /
 * worker.ts, 01:00 UTC), sent with `Authorization: Bearer $CRON_SECRET`.
 * Also sends the Business Management App's trial emails (lib/erp/reminders.ts),
 * which has no server of its own.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new NextResponse("Unauthorized", { status: 401 });
  }
  // The demo Worker has no database: nothing to bill.
  if (!isSupabaseConfigured()) return NextResponse.json({ skipped: "no_database" });
  try {
    const now = new Date();
    // Payments approved in VELTY Admin first, so the lifecycle doesn't remind or lock a clinic that paid.
    const admin = await syncAllPayments().catch(() => ({ failed: true }));
    const care = await runBillingLifecycle(now);
    const business = await runErpTrialReminders(now).catch((error) => {
      console.error("business trial emails failed:", error instanceof Error ? error.message : "unknown");
      return { failed: true };
    });
    return NextResponse.json({ ...care, business, admin });
  } catch (error) {
    console.error("billing run failed:", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "billing_run_failed" }, { status: 500 });
  }
}
