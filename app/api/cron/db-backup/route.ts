import { NextResponse, type NextRequest } from "next/server";

import { runDatabaseBackup } from "@/lib/backup/database-export";

export const maxDuration = 300;

/**
 * Nightly VELTY Care database backup to Cloudflare R2 (lib/backup/database-export.ts),
 * called by the Worker's cron trigger (worker.ts) with `Authorization: Bearer $CRON_SECRET`.
 * Then the Business Management App's database (erp/), when ERP_SUPABASE_* are set.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new NextResponse("Unauthorized", { status: 401 });
  }
  const result = await runDatabaseBackup("care");
  if (result.status === "skipped") return NextResponse.json({ skipped: result.reason });
  const { manifest, pruned } = result;
  const erp = await runDatabaseBackup("erp").catch((error: unknown) => ({
    status: "failed" as const,
    error: error instanceof Error ? error.message : "unknown error",
  }));
  const erpSummary =
    erp.status === "done"
      ? { ok: erp.manifest.ok, error: erp.manifest.error, tables: erp.manifest.tables.length, rows: erp.manifest.total_rows }
      : erp.status === "skipped"
        ? { skipped: erp.reason }
        : { ok: false, error: erp.error };
  const erpOk = erp.status !== "done" ? erp.status === "skipped" : erp.manifest.ok;
  return NextResponse.json(
    { ok: manifest.ok, error: manifest.error, tables: manifest.tables.length, rows: manifest.total_rows, bytes: manifest.total_bytes, pruned, erp: erpSummary },
    { status: manifest.ok && erpOk ? 200 : 500 },
  );
}
