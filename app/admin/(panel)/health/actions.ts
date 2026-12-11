"use server";

import { revalidatePath } from "next/cache";

import { getPlatformAdmin } from "@/lib/admin/auth";
import { runDatabaseBackup } from "@/lib/backup/database-export";

export type BackupNowState = { ok: boolean; message: string } | null;

/** "Back up now" on the Health page: runs tonight's VELTY Care database backup immediately. */
export async function backupCareNowAction(): Promise<BackupNowState> {
  const admin = await getPlatformAdmin();
  if (!admin || admin.mode !== "supabase") return { ok: false, message: "Sign in with your VELTY staff account." };
  const result = await runDatabaseBackup("care");
  if (result.status === "skipped") {
    return {
      ok: false,
      message: result.reason === "no_bucket" ? "The R2 bucket is not connected yet." : "The database keys are missing.",
    };
  }
  revalidatePath("/admin/health");
  const { manifest } = result;
  return manifest.ok
    ? { ok: true, message: `Backed up ${manifest.tables.length} tables (${manifest.total_rows.toLocaleString("en-PH")} rows).` }
    : { ok: false, message: `Backup failed: ${manifest.error ?? "unknown error"}` };
}
