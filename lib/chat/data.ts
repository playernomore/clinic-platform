import "server-only";

import type { ChatMessageRow, ChatRoomKind, RecordType } from "@/types/database";
import {
  DemoChatError,
  demoChatCreateUpload,
  demoChatDelete,
  demoChatDiscardUpload,
  demoChatEdit,
  demoChatFile,
  demoChatFileUrl,
  demoChatMarkRead,
  demoChatMessages,
  demoChatRooms,
  demoChatRoster,
  demoChatSend,
  demoChatSharedFiles,
  demoChatUnread,
  demoOpenDirect,
} from "@/lib/demo/chat-store";
import { DemoError, demoCreateUpload, demoFinalize, demoPatient, demoReceiveUpload } from "@/lib/demo/staff-store";
import { hasStaffChat } from "@/lib/plans";
import { RECORDS_BUCKET, SIGNED_URL_SECONDS, buildRecordPath, isRecordType, uploadErrorMessage } from "@/lib/records/rules";
import { logAudit } from "@/lib/staff/audit";
import type { StaffContext } from "@/lib/staff/context";
import { finalizeUpload, getUsage } from "@/lib/staff/data";
import { createClient } from "@/lib/supabase/server";
import { isTrialEnded } from "@/lib/trial";
import {
  CHART_MIME,
  CHAT_BUCKET,
  CHAT_PAGE_SIZE,
  DEMO_MAX_CHAT_FILE_BYTES,
  MAX_CHAT_BODY,
  MAX_CHAT_FILE_BYTES,
  buildChatPath,
  chatFileErrorMessage,
  checkChatFile,
  isChatPathFor,
  isImageMime,
  personLabel,
  type ChatFileError,
} from "./rules";
import type { ChatMessage, ChatOverview, ChatPerson, ChatResult, ChatRoomSummary, ChatThread, SharedFile } from "./types";

/**
 * Staff chat data access (027). Supabase runs as the signed-in user (RLS and
 * the 027 RPCs; never the service role); demo mode uses lib/demo/chat-store.
 */

async function db() {
  const supabase = await createClient();
  if (!supabase) throw new Error("Supabase is not configured");
  return supabase;
}

function reasonOf(error: { message?: string } | null | undefined): string {
  const message = error?.message ?? "unknown";
  return /^[a-z_]+$/.test(message) ? message : "unknown";
}

function demoReason(error: unknown): string {
  return error instanceof DemoChatError || error instanceof DemoError ? error.message : "unknown";
}

const MESSAGES: Record<string, string> = {
  not_found: "That conversation is no longer available.",
  addon_required: "Staff chat is not on for this clinic.",
  invalid_body: `Write a message (up to ${MAX_CHAT_BODY.toLocaleString("en-PH")} characters).`,
  invalid_patient: "That patient could not be found.",
  invalid_person: "That person is not on your active staff.",
  forbidden: "You can only change your own messages.",
  trial_ended: "Your free trial has ended, so new files can't be shared. Messages still work.",
};

function messageFor(reason: string): string {
  if (reason in MESSAGES) return MESSAGES[reason];
  if (["file_type", "file_empty", "file_too_large", "over_quota", "upload_failed", "upload_missing"].includes(reason)) {
    return chatFileErrorMessage(reason as ChatFileError);
  }
  return "Something went wrong. Please try again.";
}

export function chatEnabled(ctx: StaffContext): boolean {
  return hasStaffChat(ctx.clinic);
}

export function maxChatFileBytes(ctx: StaffContext): number {
  return ctx.mode === "demo" ? DEMO_MAX_CHAT_FILE_BYTES : MAX_CHAT_FILE_BYTES;
}

// -----------------------------------------------------------------------------
// Rooms, people, unread
// -----------------------------------------------------------------------------

async function roster(ctx: StaffContext): Promise<ChatPerson[]> {
  if (ctx.mode === "demo") {
    return demoChatRoster(ctx.clinic.id).map((row) => ({ userId: row.user_id, role: row.role, name: row.name }));
  }
  const { data, error } = await (await db()).rpc("chat_roster", { p_clinic_id: ctx.clinic.id });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({ userId: row.user_id, role: row.role, name: row.name }));
}

export async function getChatOverview(ctx: StaffContext, now: Date): Promise<ChatOverview> {
  const [people, rows] = await Promise.all([
    roster(ctx),
    ctx.mode === "demo"
      ? Promise.resolve(demoChatRooms(ctx.clinic.id, ctx.userId, now))
      : (await db()).rpc("chat_room_list", { p_clinic_id: ctx.clinic.id }).then(({ data, error }) => {
          if (error) throw new Error(error.message);
          return data ?? [];
        }),
  ]);
  const byId = new Map(people.map((person) => [person.userId, person]));
  const rooms: ChatRoomSummary[] = rows.map((row) => ({
    id: row.room_id,
    kind: row.kind,
    other: row.other_user_id
      ? (byId.get(row.other_user_id) ?? { userId: row.other_user_id, role: "secretary", name: "Former staff" })
      : null,
    lastMessageAt: row.last_message_at,
    unread: row.unread_count,
  }));
  const generalId = rooms.find((room) => room.kind === "general")?.id ?? "";
  return { me: ctx.userId, people, rooms, generalId };
}

export async function getUnreadTotal(ctx: StaffContext, now: Date): Promise<number> {
  if (!chatEnabled(ctx)) return 0;
  if (ctx.mode === "demo") return demoChatUnread(ctx.clinic.id, ctx.userId, now);
  const { data, error } = await (await db()).rpc("chat_unread_total", { p_clinic_id: ctx.clinic.id });
  if (error) return 0;
  return data ?? 0;
}

export async function openDirectRoom(ctx: StaffContext, otherUserId: string, now: Date): Promise<ChatResult<{ roomId: string }>> {
  if (ctx.mode === "demo") {
    try {
      return { ok: true, roomId: demoOpenDirect(ctx.clinic.id, ctx.userId, otherUserId, now) };
    } catch (error) {
      return { ok: false, message: messageFor(demoReason(error)) };
    }
  }
  const { data, error } = await (await db()).rpc("open_direct_room", { p_clinic_id: ctx.clinic.id, p_other_user_id: otherUserId });
  if (error || !data) return { ok: false, message: messageFor(reasonOf(error)) };
  return { ok: true, roomId: data };
}

export async function markRoomRead(ctx: StaffContext, roomId: string, now: Date): Promise<void> {
  if (ctx.mode === "demo") {
    try {
      demoChatMarkRead(ctx.clinic.id, ctx.userId, roomId, now);
    } catch {
      // Room gone: nothing to mark.
    }
    return;
  }
  await (await db()).rpc("mark_chat_room_read", { p_room_id: roomId });
}

// -----------------------------------------------------------------------------
// Messages
// -----------------------------------------------------------------------------

async function patientNames(ctx: StaffContext, ids: string[], now: Date): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (!ids.length) return names;
  if (ctx.mode === "demo") {
    for (const id of ids) {
      const chart = demoPatient(ctx.clinic.id, id, now);
      if (chart) names.set(id, chart.patient.full_name);
    }
    return names;
  }
  const { data } = await (await db()).from("patients").select("id, full_name").eq("clinic_id", ctx.clinic.id).in("id", ids);
  for (const row of data ?? []) names.set(row.id, row.full_name);
  return names;
}

async function hydrate(ctx: StaffContext, rows: ChatMessageRow[], people: ChatPerson[], now: Date): Promise<ChatMessage[]> {
  const names = new Map(people.map((person) => [person.userId, personLabel(person.name)]));
  const patients = await patientNames(ctx, [...new Set(rows.map((row) => row.patient_id).filter((id): id is string => !!id))], now);
  return rows.map((row) => ({
    id: row.id,
    roomId: row.room_id,
    senderId: row.sender_id,
    senderName: row.sender_id ? (names.get(row.sender_id) ?? "Former staff") : "Former staff",
    mine: row.sender_id === ctx.userId,
    body: row.body,
    createdAt: row.created_at,
    editedAt: row.edited_at,
    deleted: !!row.deleted_at,
    patient: row.patient_id ? { id: row.patient_id, name: patients.get(row.patient_id) ?? "Patient" } : null,
    file:
      row.file_path && !row.deleted_at && row.file_mime
        ? {
            name: row.file_name ?? "file",
            size: row.file_size_bytes ?? 0,
            mime: row.file_mime,
            isImage: isImageMime(row.file_mime),
            chartable: CHART_MIME.has(row.file_mime),
          }
        : null,
  }));
}

/** The latest messages of a room (oldest first), or the page before `before`. */
export async function listMessages(
  ctx: StaffContext,
  roomId: string,
  options: { before?: string | null; people?: ChatPerson[] },
  now: Date,
): Promise<ChatThread | null> {
  const people = options.people ?? (await roster(ctx));
  if (ctx.mode === "demo") {
    try {
      const { rows, hasMore } = demoChatMessages(ctx.clinic.id, ctx.userId, roomId, { before: options.before, limit: CHAT_PAGE_SIZE }, now);
      return { messages: await hydrate(ctx, rows, people, now), hasMore };
    } catch {
      return null;
    }
  }
  const supabase = await db();
  const { data: room } = await supabase.from("chat_rooms").select("id").eq("id", roomId).eq("clinic_id", ctx.clinic.id).maybeSingle();
  if (!room) return null;
  let request = supabase.from("chat_messages").select("*").eq("room_id", roomId);
  if (options.before) request = request.lt("created_at", options.before);
  const { data, error } = await request.order("created_at", { ascending: false }).limit(CHAT_PAGE_SIZE + 1);
  if (error) throw new Error(error.message);
  const rows = data.slice(0, CHAT_PAGE_SIZE).reverse();
  return { messages: await hydrate(ctx, rows, people, now), hasMore: data.length > CHAT_PAGE_SIZE };
}

export async function sendMessage(
  ctx: StaffContext,
  input: { roomId: string; body: string; patientId: string | null; filePath: string | null; fileName: string | null },
  now: Date,
): Promise<ChatResult<{ messageId: string }>> {
  if (input.filePath && !isChatPathFor(input.filePath, ctx.clinic.id)) return { ok: false, message: messageFor("unknown") };
  if (ctx.mode === "demo") {
    try {
      const row = demoChatSend(ctx.clinic.id, ctx.userId, input, ctx.clinic.storage_quota_bytes, now);
      return { ok: true, messageId: row.id };
    } catch (error) {
      const reason = demoReason(error);
      if (input.filePath && reason !== "already_saved") demoChatDiscardUpload(ctx.clinic.id, input.filePath, now);
      return { ok: false, message: messageFor(reason) };
    }
  }
  const supabase = await db();
  const { data, error } = await supabase.rpc("send_chat_message", {
    p_room_id: input.roomId,
    p_body: input.body,
    p_patient_id: input.patientId,
    p_file_path: input.filePath,
    p_file_name: input.fileName,
  });
  if (error || !data) {
    const reason = reasonOf(error);
    // Do not leave an unsent file behind (it would still count against the quota).
    if (input.filePath && reason !== "already_saved") await supabase.storage.from(CHAT_BUCKET).remove([input.filePath]);
    return { ok: false, message: messageFor(reason) };
  }
  return { ok: true, messageId: data.id };
}

export async function editMessage(ctx: StaffContext, messageId: string, body: string, now: Date): Promise<ChatResult> {
  if (ctx.mode === "demo") {
    try {
      demoChatEdit(ctx.clinic.id, ctx.userId, messageId, body, now);
      return { ok: true };
    } catch (error) {
      return { ok: false, message: messageFor(demoReason(error)) };
    }
  }
  const { error } = await (await db()).rpc("edit_chat_message", { p_message_id: messageId, p_body: body });
  return error ? { ok: false, message: messageFor(reasonOf(error)) } : { ok: true };
}

export async function deleteMessage(ctx: StaffContext, messageId: string, now: Date): Promise<ChatResult> {
  if (ctx.mode === "demo") {
    try {
      demoChatDelete(ctx.clinic.id, ctx.userId, messageId, now);
      return { ok: true };
    } catch (error) {
      return { ok: false, message: messageFor(demoReason(error)) };
    }
  }
  const supabase = await db();
  const { data: path, error } = await supabase.rpc("delete_chat_message", { p_message_id: messageId });
  if (error) return { ok: false, message: messageFor(reasonOf(error)) };
  if (path) {
    const { error: removeError } = await supabase.storage.from(CHAT_BUCKET).remove([path]);
    if (removeError) console.error("chat file remove failed:", removeError.message);
  }
  return { ok: true };
}

// -----------------------------------------------------------------------------
// Files
// -----------------------------------------------------------------------------

export type ChatUploadTarget =
  | { ok: true; path: string; url: string; headers: Record<string, string> }
  | { ok: false; reason: ChatFileError };

export async function createChatUpload(
  ctx: StaffContext,
  file: { size: number; type: string },
  now: Date,
): Promise<ChatUploadTarget> {
  if (!chatEnabled(ctx)) return { ok: false, reason: "unknown" };
  if (isTrialEnded(ctx.clinic, now)) return { ok: false, reason: "trial_ended" };
  const check = checkChatFile(file, await getUsage(ctx, now), maxChatFileBytes(ctx));
  if (!check.ok) return check;

  const path = buildChatPath(ctx.clinic.id, crypto.randomUUID(), file.type);
  const headers = { "content-type": file.type, "x-upsert": "false", "cache-control": "max-age=3600" };
  if (ctx.mode === "demo") {
    const key = demoChatCreateUpload(ctx.clinic.id, path, file.size, file.type, now);
    return { ok: true, path, url: `/api/demo/chat-uploads/${key}`, headers };
  }
  const { data, error } = await (await db()).storage.from(CHAT_BUCKET).createSignedUploadUrl(path);
  if (error || !data) {
    console.error("chat createSignedUploadUrl failed:", error?.message);
    return { ok: false, reason: "unknown" };
  }
  return { ok: true, path, url: data.signedUrl, headers };
}

/** An upload the person cancelled before sending. */
export async function discardChatUpload(ctx: StaffContext, path: string, now: Date): Promise<void> {
  if (!isChatPathFor(path, ctx.clinic.id)) return;
  if (ctx.mode === "demo") return demoChatDiscardUpload(ctx.clinic.id, path, now);
  // The storage policy only allows removing files no live message uses.
  await (await db()).storage.from(CHAT_BUCKET).remove([path]);
}

/**
 * Short-lived link to a chat file. Opening or downloading is logged in the
 * audit trail (RA 10173); inline image previews are not.
 */
export async function getChatFileUrl(
  ctx: StaffContext,
  messageId: string,
  mode: "preview" | "open" | "download",
  now: Date,
): Promise<string | null> {
  if (!chatEnabled(ctx)) return null;
  if (ctx.mode === "demo") {
    const url = demoChatFileUrl(ctx.clinic.id, ctx.userId, messageId, mode === "download", now);
    if (url && mode !== "preview") await logAudit(ctx, `chat.file_${mode === "open" ? "opened" : "downloaded"}`, "chat_messages", messageId, {}, now);
    return url;
  }
  const supabase = await db();
  const { data: row } = await supabase
    .from("chat_messages")
    .select("id, file_path, file_name, deleted_at")
    .eq("clinic_id", ctx.clinic.id)
    .eq("id", messageId)
    .maybeSingle();
  if (!row?.file_path || row.deleted_at) return null;
  const { data, error } = await supabase.storage
    .from(CHAT_BUCKET)
    .createSignedUrl(row.file_path, SIGNED_URL_SECONDS, mode === "download" ? { download: row.file_name ?? "file" } : undefined);
  if (error || !data) return null;
  if (mode !== "preview") {
    await logAudit(ctx, `chat.file_${mode === "open" ? "opened" : "downloaded"}`, "chat_messages", row.id, {}, now);
  }
  return data.signedUrl;
}

function roomLabel(kind: ChatRoomKind, other: string | null): string {
  return kind === "general" ? "General" : other ? personLabel(other) : "Direct message";
}

export async function listSharedFiles(ctx: StaffContext, query: string, now: Date): Promise<SharedFile[]> {
  const people = await roster(ctx);
  const names = new Map(people.map((person) => [person.userId, person.name]));
  const q = query.trim().toLowerCase();

  let pairs: { row: ChatMessageRow; kind: ChatRoomKind; other: string | null }[];
  if (ctx.mode === "demo") {
    pairs = demoChatSharedFiles(ctx.clinic.id, ctx.userId, now).map(({ row, room }) => ({
      row,
      kind: room.kind,
      other: room.kind === "direct" ? (room.user_a === ctx.userId ? room.user_b : room.user_a) : null,
    }));
  } else {
    const supabase = await db();
    let request = supabase
      .from("chat_messages")
      .select("*, chat_rooms!inner(kind, user_a, user_b)")
      .eq("clinic_id", ctx.clinic.id)
      .not("file_path", "is", null)
      .is("deleted_at", null);
    if (q) request = request.ilike("file_name", `%${q.replace(/[%_\\]/g, "")}%`);
    const { data, error } = await request.order("created_at", { ascending: false }).limit(200);
    if (error) throw new Error(error.message);
    type Joined = ChatMessageRow & { chat_rooms: { kind: ChatRoomKind; user_a: string | null; user_b: string | null } };
    pairs = (data as unknown as Joined[]).map(({ chat_rooms: room, ...row }) => ({
      row,
      kind: room.kind,
      other: room.kind === "direct" ? (room.user_a === ctx.userId ? room.user_b : room.user_a) : null,
    }));
  }
  if (q) pairs = pairs.filter(({ row }) => (row.file_name ?? "").toLowerCase().includes(q));

  const messages = await hydrate(ctx, pairs.map(({ row }) => row), people, now);
  return messages.flatMap((message, i) =>
    message.file
      ? [
          {
            messageId: message.id,
            roomId: message.roomId,
            roomLabel: roomLabel(pairs[i].kind, pairs[i].other ? (names.get(pairs[i].other!) ?? null) : null),
            senderName: message.senderName,
            createdAt: message.createdAt,
            patient: message.patient,
            file: message.file,
          },
        ]
      : [],
  );
}

/**
 * Files a shared PDF or image into a patient's chart: a copy goes to
 * patient-records ({clinic}/{patient}/{uuid}.ext) and becomes a normal record
 * (finalize_record_upload checks the quota and writes its own audit row).
 */
export async function saveChatFileToChart(
  ctx: StaffContext,
  input: { messageId: string; patientId: string; recordType: string; title: string },
  now: Date,
): Promise<ChatResult<{ recordId: string }>> {
  if (!isRecordType(input.recordType) || input.recordType === "lab_request") return { ok: false, message: uploadErrorMessage("invalid_type") };
  const recordType: RecordType = input.recordType;
  const title = input.title.trim().slice(0, 160);
  if (!title) return { ok: false, message: uploadErrorMessage("invalid_title") };
  if (isTrialEnded(ctx.clinic, now)) return { ok: false, message: uploadErrorMessage("trial_ended") };

  if (ctx.mode === "demo") {
    try {
      const { file } = demoChatFile(ctx.clinic.id, ctx.userId, input.messageId, now);
      if (!CHART_MIME.has(file.mime)) return { ok: false, message: uploadErrorMessage("file_type") };
      const path = buildRecordPath(ctx.clinic.id, input.patientId, crypto.randomUUID(), file.mime);
      const key = demoCreateUpload(ctx.clinic.id, input.patientId, path, file.bytes.byteLength, file.mime, now);
      const received = demoReceiveUpload(key, file.bytes, file.mime, now);
      if (received) return { ok: false, message: uploadErrorMessage(received === "file_type" ? "file_type" : "upload_failed") };
      const record = demoFinalize(ctx.clinic.id, input.patientId, path, recordType, title, ctx.clinic.storage_quota_bytes, now);
      await logAudit(ctx, "chat.file_saved_to_chart", "chat_messages", input.messageId, { patient_id: input.patientId, record_id: record.id }, now);
      return { ok: true, recordId: record.id };
    } catch (error) {
      const reason = demoReason(error);
      return { ok: false, message: reason === "over_quota" ? uploadErrorMessage("over_quota") : messageFor(reason) };
    }
  }

  const supabase = await db();
  const [{ data: row }, { data: patient }] = await Promise.all([
    supabase.from("chat_messages").select("id, file_path, file_mime, deleted_at").eq("clinic_id", ctx.clinic.id).eq("id", input.messageId).maybeSingle(),
    supabase.from("patients").select("id").eq("clinic_id", ctx.clinic.id).eq("id", input.patientId).maybeSingle(),
  ]);
  if (!row?.file_path || row.deleted_at) return { ok: false, message: messageFor("not_found") };
  if (!patient) return { ok: false, message: uploadErrorMessage("not_found") };
  if (!row.file_mime || !CHART_MIME.has(row.file_mime)) return { ok: false, message: uploadErrorMessage("file_type") };

  const path = buildRecordPath(ctx.clinic.id, input.patientId, crypto.randomUUID(), row.file_mime);
  const { error: copyError } = await supabase.storage.from(CHAT_BUCKET).copy(row.file_path, path, { destinationBucket: RECORDS_BUCKET });
  if (copyError) {
    console.error("chat file copy failed:", copyError.message);
    return { ok: false, message: uploadErrorMessage("upload_failed") };
  }
  const saved = await finalizeUpload(ctx, { patientId: input.patientId, path, recordType, title }, now);
  if (!saved.ok) return { ok: false, message: uploadErrorMessage(saved.reason) };
  await logAudit(ctx, "chat.file_saved_to_chart", "chat_messages", row.id, { patient_id: input.patientId, record_id: saved.recordId }, now);
  return { ok: true, recordId: saved.recordId };
}
