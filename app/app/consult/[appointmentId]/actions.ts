"use server";

import { buildNote, isClinician, type NoteInput } from "@/lib/consult/notes";
import { scheduleRealtimeBackup } from "@/lib/drive/backup";
import { isUuid } from "@/lib/records/rules";
import { getStaffContext } from "@/lib/staff/context";
import { saveClinicalNote, setQueueStatus } from "@/lib/staff/data";
import { currentTime } from "@/lib/time";

export type SaveNoteResult = { ok: true; recordId: string; completed: boolean } | { ok: false; reason: string };

/** Saves a SOAP note, prescription or certificate; optionally completes the consult. */
export async function saveNoteAction(input: {
  appointmentId: string;
  note: NoteInput;
  complete: boolean;
}): Promise<SaveNoteResult> {
  if (!isUuid(input.appointmentId)) return { ok: false, reason: "not_found" };
  const ctx = await getStaffContext();
  if (!ctx) return { ok: false, reason: "not_found" };
  if (!isClinician(ctx.role)) return { ok: false, reason: "forbidden" };

  const built = buildNote(input.note);
  if (!built.ok) return built;

  const now = currentTime();
  const saved = await saveClinicalNote(
    ctx,
    { appointmentId: input.appointmentId, type: input.note.type, title: built.title, text: built.text, restDays: built.restDays },
    now,
  );
  if (!saved.ok) return saved;

  let completed = false;
  if (input.complete) {
    const moved = await setQueueStatus(ctx, input.appointmentId, "completed", now);
    completed = moved.ok;
  }
  scheduleRealtimeBackup(ctx);
  return { ok: true, recordId: saved.recordId, completed };
}

/** Queue moves from the consult screen (call in, send back, complete, reopen). */
export async function consultStatusAction(
  appointmentId: string,
  status: "in_consult" | "completed" | "waiting",
): Promise<{ ok: boolean; reason?: string }> {
  if (!isUuid(appointmentId) || !["in_consult", "completed", "waiting"].includes(status)) {
    return { ok: false, reason: "not_found" };
  }
  const ctx = await getStaffContext();
  if (!ctx) return { ok: false, reason: "not_found" };
  return setQueueStatus(ctx, appointmentId, status, currentTime());
}
