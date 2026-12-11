import "server-only";

import { after } from "next/server";

import type { MedicalRecordRow } from "@/types/database";
import { demoDrive, demoDriveRun } from "@/lib/demo/staff-store";
import { renderNotePdf } from "@/lib/export/pdf";
import { ALLOWED_MIME, RECORDS_BUCKET } from "@/lib/records/rules";
import type { StaffContext } from "@/lib/staff/context";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseThemeConfig } from "@/lib/theme";
import { decryptToken } from "./crypto";
import {
  DriveAuthError,
  ROOT_FOLDER_NAME,
  accessTokenFor,
  createFolder,
  folderExists,
  googleConfig,
  uploadFile,
} from "./google";

/**
 * One-way backup of patient records to the clinic's own Google Drive
 * (Package B and C, clinics.drive_sync_enabled). Supabase stays the source of
 * truth: the job only ever writes to Drive and never reads records back.
 *
 *   Clinic Records Backup/<patient id>/<date>-<type>-<record id>.pdf
 *
 * Folders are named by id, never by patient name. Written notes are uploaded
 * as PDFs. Runs with the service role (the cron has no user session).
 *   Package B: daily (Cloudflare cron trigger).
 *   Package C: also right after each upload or note (after()).
 */

export type DriveAvailability =
  | { state: "not_in_plan" }
  | { state: "disabled" }
  | { state: "not_configured" }
  | { state: "ready"; realtime: boolean };

export function driveAvailability(ctx: StaffContext): DriveAvailability {
  if (ctx.plan.driveSync === "none") return { state: "not_in_plan" };
  if (!ctx.clinic.drive_sync_enabled) return { state: "disabled" };
  if (ctx.mode === "supabase" && !googleConfig()) return { state: "not_configured" };
  return { state: "ready", realtime: ctx.plan.driveSync === "realtime" };
}

export type DriveStatus = {
  connected: boolean;
  email: string | null;
  connectedAt: string | null;
  lastRunAt: string | null;
  lastRunStatus: "ok" | "partial" | "failed" | null;
  lastError: string | null;
  done: number;
  failed: number;
  pending: number;
};

export async function getDriveStatus(ctx: StaffContext, now: Date): Promise<DriveStatus> {
  if (ctx.mode === "demo") {
    const { drive, records } = demoDrive(ctx.clinic.id, now);
    const done = records.filter((record) => drive.synced.has(record.id)).length;
    return {
      connected: drive.connected,
      email: drive.email,
      connectedAt: drive.connectedAt,
      lastRunAt: drive.lastRunAt,
      lastRunStatus: drive.lastRunStatus,
      lastError: null,
      done,
      failed: 0,
      pending: drive.connected ? records.length - done : 0,
    };
  }
  const empty: DriveStatus = {
    connected: false,
    email: null,
    connectedAt: null,
    lastRunAt: null,
    lastRunStatus: null,
    lastError: null,
    done: 0,
    failed: 0,
    pending: 0,
  };
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return empty;
  const admin = createAdminClient();
  const { data: connection } = await admin
    .from("clinic_drive_connections")
    .select("google_email, connected_at, last_run_at, last_run_status, last_error")
    .eq("clinic_id", ctx.clinic.id)
    .maybeSingle();
  if (!connection) return empty;

  const count = (status: "done" | "failed") =>
    admin
      .from("drive_backup_items")
      .select("record_id", { count: "exact", head: true })
      .eq("clinic_id", ctx.clinic.id)
      .eq("status", status);
  const [done, failed, total] = await Promise.all([
    count("done"),
    count("failed"),
    admin.from("medical_records").select("id", { count: "exact", head: true }).eq("clinic_id", ctx.clinic.id),
  ]);
  return {
    connected: true,
    email: connection.google_email,
    connectedAt: connection.connected_at,
    lastRunAt: connection.last_run_at,
    lastRunStatus: connection.last_run_status,
    lastError: connection.last_error,
    done: done.count ?? 0,
    failed: failed.count ?? 0,
    pending: Math.max(0, (total.count ?? 0) - (done.count ?? 0)),
  };
}

export type RunResult = { uploaded: number; failed: number; remaining: boolean; error?: string };

/** Package C: push new records right after the response is sent. */
export function scheduleRealtimeBackup(ctx: StaffContext): void {
  const availability = driveAvailability(ctx);
  if (availability.state !== "ready" || !availability.realtime) return;
  const clinicId = ctx.clinic.id;
  if (ctx.mode === "demo") {
    if (demoDrive(clinicId, new Date()).drive.connected) demoDriveRun(clinicId, new Date());
    return;
  }
  after(async () => {
    try {
      await runDriveBackup(clinicId, { limit: 10, budgetMs: 25000 });
    } catch (error) {
      console.error("realtime drive backup failed:", error instanceof Error ? error.message : error);
    }
  });
}

function fileName(record: MedicalRecordRow, ext: string): string {
  return `${record.created_at.slice(0, 10)}-${record.record_type}-${record.id.slice(0, 8)}.${ext}`;
}

/**
 * Uploads records that are not in Drive yet, oldest first, until the limit or
 * the time budget runs out. Safe to run twice: each record is marked done
 * once, and a failed record is retried up to 5 times.
 */
export async function runDriveBackup(
  clinicId: string,
  options: { limit?: number; budgetMs?: number } = {},
): Promise<RunResult> {
  const startedAt = Date.now();
  const budget = options.budgetMs ?? 50000;
  const admin = createAdminClient();

  const { data: clinic } = await admin
    .from("clinics")
    .select("id, name, plan_tier, drive_sync_enabled, theme_config")
    .eq("id", clinicId)
    .single();
  const { data: connection } = await admin
    .from("clinic_drive_connections")
    .select("*")
    .eq("clinic_id", clinicId)
    .maybeSingle();
  if (!clinic || !connection || !clinic.drive_sync_enabled || clinic.plan_tier === "A") {
    return { uploaded: 0, failed: 0, remaining: false, error: "not_enabled" };
  }

  const finish = async (result: RunResult) => {
    await admin
      .from("clinic_drive_connections")
      .update({
        last_run_at: new Date().toISOString(),
        last_run_status: result.error ? "failed" : result.failed ? "partial" : "ok",
        last_error: result.error ?? null,
      })
      .eq("clinic_id", clinicId);
    if (result.uploaded || result.failed || result.error) {
      await admin.from("audit_logs").insert({
        clinic_id: clinicId,
        actor_id: null,
        action: "drive.backup.run",
        target_table: "clinics",
        target_id: clinicId,
        details: { uploaded: result.uploaded, failed: result.failed, error: result.error ?? null },
      });
    }
    return result;
  };

  let accessToken: string;
  try {
    accessToken = await accessTokenFor(decryptToken(connection.refresh_token_enc));
  } catch (error) {
    const message =
      error instanceof DriveAuthError
        ? "Google access was removed. Reconnect Google Drive."
        : "Could not reach Google Drive.";
    return finish({ uploaded: 0, failed: 0, remaining: true, error: message });
  }

  // The clinic may have deleted the backup folder in Drive: start a new one.
  let rootId = connection.root_folder_id;
  if (!(await folderExists(accessToken, rootId))) {
    rootId = await createFolder(accessToken, ROOT_FOLDER_NAME);
    await admin.from("clinic_drive_connections").update({ root_folder_id: rootId }).eq("clinic_id", clinicId);
    await admin.from("drive_folders").delete().eq("clinic_id", clinicId);
    await admin.from("drive_backup_items").delete().eq("clinic_id", clinicId);
  }

  const limit = options.limit ?? 50;
  const { data: pending, error } = await admin.rpc("drive_pending_records", { p_clinic_id: clinicId, p_limit: limit + 1 });
  if (error) return finish({ uploaded: 0, failed: 0, remaining: true, error: "Could not read records." });

  const theme = parseThemeConfig(clinic.theme_config);
  const folders = new Map<string, string>();
  const { data: knownFolders } = await admin.from("drive_folders").select("patient_id, folder_id").eq("clinic_id", clinicId);
  for (const row of knownFolders ?? []) folders.set(row.patient_id, row.folder_id);

  let uploaded = 0;
  let failed = 0;
  const batch = pending.slice(0, limit);
  for (const record of batch) {
    if (Date.now() - startedAt > budget) break;
    try {
      let folderId = folders.get(record.patient_id);
      if (!folderId) {
        folderId = await createFolder(accessToken, record.patient_id, rootId);
        folders.set(record.patient_id, folderId);
        await admin.from("drive_folders").upsert({ clinic_id: clinicId, patient_id: record.patient_id, folder_id: folderId });
      }

      let bytes: Uint8Array;
      let mimeType: string;
      let name: string;
      if (record.storage_path) {
        const { data: blob, error: downloadError } = await admin.storage.from(RECORDS_BUCKET).download(record.storage_path);
        if (downloadError || !blob) throw new Error("download_failed");
        bytes = new Uint8Array(await blob.arrayBuffer());
        mimeType = record.mime_type ?? "application/octet-stream";
        name = fileName(record, ALLOWED_MIME[mimeType] ?? record.storage_path.split(".").pop() ?? "bin");
      } else {
        const { data: patient } = await admin.from("patients").select("*").eq("id", record.patient_id).single();
        if (!patient) throw new Error("patient_missing");
        bytes = await renderNotePdf({
          clinic: { name: clinic.name, address: theme.address, phone: theme.phone, email: theme.email },
          patient,
          record,
          doctor: { name: null },
          now: new Date(),
        });
        mimeType = "application/pdf";
        name = fileName(record, "pdf");
      }

      const driveFileId = await uploadFile(accessToken, {
        name,
        mimeType,
        parentId: folderId,
        bytes,
        description: `VELTY Care record ${record.id}`,
      });
      await admin.from("drive_backup_items").upsert({
        record_id: record.id,
        clinic_id: clinicId,
        status: "done",
        drive_file_id: driveFileId,
        last_error: null,
        synced_at: new Date().toISOString(),
      });
      uploaded += 1;
    } catch (cause) {
      if (cause instanceof DriveAuthError) {
        return finish({ uploaded, failed, remaining: true, error: "Google access was removed. Reconnect Google Drive." });
      }
      failed += 1;
      const { data: existing } = await admin
        .from("drive_backup_items")
        .select("attempts")
        .eq("record_id", record.id)
        .maybeSingle();
      await admin.from("drive_backup_items").upsert({
        record_id: record.id,
        clinic_id: clinicId,
        status: "failed",
        attempts: (existing?.attempts ?? 0) + 1,
        last_error: cause instanceof Error ? cause.message.slice(0, 200) : "unknown",
        synced_at: new Date().toISOString(),
      });
    }
  }

  return finish({ uploaded, failed, remaining: pending.length > uploaded + failed });
}

/** Cron: every connected Package B/C clinic, until the time budget runs out. */
export async function runAllDriveBackups(budgetMs = 50000): Promise<{ clinics: number; uploaded: number; failed: number }> {
  const startedAt = Date.now();
  const admin = createAdminClient();
  const { data: connections } = await admin
    .from("clinic_drive_connections")
    .select("clinic_id, last_run_at")
    .order("last_run_at", { ascending: true, nullsFirst: true });
  let clinics = 0;
  let uploaded = 0;
  let failed = 0;
  for (const connection of connections ?? []) {
    const left = budgetMs - (Date.now() - startedAt);
    if (left < 5000) break;
    const result = await runDriveBackup(connection.clinic_id, { limit: 200, budgetMs: left - 3000 });
    if (result.error === "not_enabled") continue;
    clinics += 1;
    uploaded += result.uploaded;
    failed += result.failed;
  }
  return { clinics, uploaded, failed };
}
