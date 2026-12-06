"use server";

import { scheduleRealtimeBackup } from "@/lib/drive/backup";
import { isRecordType, isUuid, type UploadErrorReason } from "@/lib/records/rules";
import { getStaffContext } from "@/lib/staff/context";
import {
  createUploadTarget,
  finalizeUpload,
  getRecordViewUrl,
  type FinalizeResult,
  type UploadTarget,
} from "@/lib/staff/data";
import { currentTime } from "@/lib/time";

/**
 * Step 1 of an upload: check type, size and quota, then hand the browser a
 * signed URL so the file goes straight to storage (never through Next.js).
 */
export async function requestRecordUpload(input: {
  patientId: string;
  size: number;
  type: string;
}): Promise<UploadTarget> {
  if (!isUuid(input.patientId)) return { ok: false, reason: "not_found" };
  const ctx = await getStaffContext();
  if (!ctx) return { ok: false, reason: "not_found" };
  return createUploadTarget(ctx, input.patientId, { size: Number(input.size), type: String(input.type) }, currentTime());
}

/** Step 2: storage has the file; record it (size comes from storage, not the browser). */
export async function completeRecordUpload(input: {
  patientId: string;
  path: string;
  recordType: string;
  title: string;
}): Promise<FinalizeResult> {
  const title = String(input.title ?? "").replace(/\s+/g, " ").trim();
  if (!isUuid(input.patientId)) return { ok: false, reason: "not_found" };
  if (!isRecordType(input.recordType)) return { ok: false, reason: "invalid_type" };
  if (!title || title.length > 160) return { ok: false, reason: "invalid_title" };
  const ctx = await getStaffContext();
  if (!ctx) return { ok: false, reason: "not_found" };

  const result = await finalizeUpload(
    ctx,
    { patientId: input.patientId, path: String(input.path), recordType: input.recordType, title },
    currentTime(),
  );
  if (result.ok) scheduleRealtimeBackup(ctx);
  return result;
}

export async function openRecord(recordId: string): Promise<{ url: string } | { error: UploadErrorReason }> {
  if (!isUuid(recordId)) return { error: "not_found" };
  const ctx = await getStaffContext();
  if (!ctx) return { error: "not_found" };
  const url = await getRecordViewUrl(ctx, recordId, currentTime());
  return url ? { url } : { error: "not_found" };
}
