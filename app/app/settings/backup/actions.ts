"use server";

import { demoDriveConnect, demoDriveRun } from "@/lib/demo/staff-store";
import { driveAvailability, runDriveBackup } from "@/lib/drive/backup";
import { decryptToken } from "@/lib/drive/crypto";
import { revokeToken } from "@/lib/drive/google";
import { logAudit } from "@/lib/staff/audit";
import { getStaffContext } from "@/lib/staff/context";
import { createAdminClient } from "@/lib/supabase/admin";
import { currentTime } from "@/lib/time";

export type BackupActionResult = { ok: true; message: string } | { ok: false; message: string };

async function ownerContext() {
  const ctx = await getStaffContext();
  if (!ctx || ctx.role !== "owner" || driveAvailability(ctx).state !== "ready") return null;
  return ctx;
}

export async function backupNowAction(): Promise<BackupActionResult> {
  const ctx = await ownerContext();
  if (!ctx) return { ok: false, message: "Only the clinic owner can run a backup." };
  if (ctx.mode === "demo") {
    const count = demoDriveRun(ctx.clinic.id, currentTime());
    return { ok: true, message: count ? `${count} records copied to Google Drive (demo).` : "Everything is already backed up." };
  }
  const result = await runDriveBackup(ctx.clinic.id, { limit: 50, budgetMs: 45000 });
  if (result.error) return { ok: false, message: result.error === "not_enabled" ? "Connect Google Drive first." : result.error };
  const parts = [`${result.uploaded} records copied`];
  if (result.failed) parts.push(`${result.failed} failed (retried on the next run)`);
  if (result.remaining) parts.push("more will follow on the next run");
  return { ok: true, message: `${parts.join(", ")}.` };
}

export async function disconnectDriveAction(): Promise<BackupActionResult> {
  const ctx = await ownerContext();
  if (!ctx) return { ok: false, message: "Only the clinic owner can disconnect Google Drive." };
  const now = currentTime();
  if (ctx.mode === "demo") {
    demoDriveConnect(ctx.clinic.id, false, now);
    return { ok: true, message: "Google Drive disconnected (demo)." };
  }
  const admin = createAdminClient();
  const { data: connection } = await admin
    .from("clinic_drive_connections")
    .select("refresh_token_enc")
    .eq("clinic_id", ctx.clinic.id)
    .maybeSingle();
  if (connection) {
    try {
      await revokeToken(decryptToken(connection.refresh_token_enc));
    } catch {
      // The token may already be gone; removing our copy is what matters.
    }
    await admin.from("clinic_drive_connections").delete().eq("clinic_id", ctx.clinic.id);
    await admin.from("drive_backup_items").delete().eq("clinic_id", ctx.clinic.id);
    await admin.from("drive_folders").delete().eq("clinic_id", ctx.clinic.id);
  }
  await logAudit(ctx, "drive.disconnected", "clinics", ctx.clinic.id, {}, now);
  return {
    ok: true,
    message: "Google Drive disconnected. Files already in Drive stay there; delete them in Drive if you no longer need them.",
  };
}
