import { NextResponse, type NextRequest } from "next/server";

import { runDatabaseBackup } from "@/lib/backup/database-export";

export const maxDuration = 300;

/**
 * Nightly VELTYCare database backup to Cloudflare R2 (lib/backup/database-export.ts),
 * called by the Worker's cron trigger (worker.ts) with `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new NextResponse("Unauthorized", { status: 401 });
  }
  const result = await runDatabaseBackup("care");
  if (result.status === "skipped") return NextResponse.json({ skipped: result.reason });
  const { manifest, pruned } = result;
  return NextResponse.json(
    { ok: manifest.ok, error: manifest.error, tables: manifest.tables.length, rows: manifest.total_rows, bytes: manifest.total_bytes, pruned },
    { status: manifest.ok ? 200 : 500 },
  );
}
