"use server";

import {
  chatEnabled,
  createChatUpload,
  deleteMessage,
  discardChatUpload,
  editMessage,
  getChatOverview,
  getUnreadTotal,
  listMessages,
  markRoomRead,
  openDirectRoom,
  saveChatFileToChart,
  sendMessage,
  type ChatUploadTarget,
} from "@/lib/chat/data";
import { chatMimeOf } from "@/lib/chat/rules";
import type { ChatOverview, ChatResult, ChatThread } from "@/lib/chat/types";
import { scheduleRealtimeBackup } from "@/lib/drive/backup";
import { isUuid } from "@/lib/records/rules";
import { getStaffContext, type StaffContext } from "@/lib/staff/context";
import { searchPatients } from "@/lib/staff/data";
import { currentTime } from "@/lib/time";

const NOT_AVAILABLE = { ok: false as const, message: "Staff chat is not available. Refresh the page and try again." };

async function chatContext(): Promise<StaffContext | null> {
  const ctx = await getStaffContext();
  return ctx && chatEnabled(ctx) ? ctx : null;
}

/** Room list + the open room's latest messages, for the live chat page. */
export async function loadChat(roomId: string): Promise<{ overview: ChatOverview; thread: ChatThread | null } | null> {
  const ctx = await chatContext();
  if (!ctx || !isUuid(roomId)) return null;
  const now = currentTime();
  const overview = await getChatOverview(ctx, now);
  const thread = await listMessages(ctx, roomId, { people: overview.people }, now);
  return { overview, thread };
}

export async function loadOlderMessages(roomId: string, before: string): Promise<ChatThread | null> {
  const ctx = await chatContext();
  if (!ctx || !isUuid(roomId) || Number.isNaN(Date.parse(before))) return null;
  return listMessages(ctx, roomId, { before }, currentTime());
}

export async function unreadChatCount(): Promise<number> {
  const ctx = await getStaffContext();
  return ctx ? getUnreadTotal(ctx, currentTime()) : 0;
}

export async function markChatRead(roomId: string): Promise<void> {
  const ctx = await chatContext();
  if (ctx && isUuid(roomId)) await markRoomRead(ctx, roomId, currentTime());
}

export async function openDirectChat(otherUserId: string): Promise<ChatResult<{ roomId: string }>> {
  const ctx = await chatContext();
  if (!ctx) return NOT_AVAILABLE;
  if (!isUuid(otherUserId)) return { ok: false, message: "That person is not on your active staff." };
  return openDirectRoom(ctx, otherUserId, currentTime());
}

export async function sendChatMessage(input: {
  roomId: string;
  body: string;
  patientId?: string | null;
  filePath?: string | null;
  fileName?: string | null;
}): Promise<ChatResult<{ messageId: string }>> {
  const ctx = await chatContext();
  if (!ctx || !isUuid(input.roomId)) return NOT_AVAILABLE;
  const patientId = input.patientId && isUuid(input.patientId) ? input.patientId : null;
  return sendMessage(
    ctx,
    {
      roomId: input.roomId,
      body: String(input.body ?? ""),
      patientId,
      filePath: typeof input.filePath === "string" ? input.filePath : null,
      fileName: typeof input.fileName === "string" ? input.fileName.slice(0, 300) : null,
    },
    currentTime(),
  );
}

export async function editChatMessage(messageId: string, body: string): Promise<ChatResult> {
  const ctx = await chatContext();
  if (!ctx || !isUuid(messageId)) return NOT_AVAILABLE;
  return editMessage(ctx, messageId, String(body ?? ""), currentTime());
}

export async function deleteChatMessage(messageId: string): Promise<ChatResult> {
  const ctx = await chatContext();
  if (!ctx || !isUuid(messageId)) return NOT_AVAILABLE;
  return deleteMessage(ctx, messageId, currentTime());
}

/** Step 1 of sharing a file: type, size and quota checks, then a signed upload URL (straight to storage). */
export async function requestChatUpload(input: { size: number; type: string; name: string }): Promise<ChatUploadTarget> {
  const ctx = await chatContext();
  if (!ctx) return { ok: false, reason: "unknown" };
  const type = chatMimeOf({ type: String(input.type ?? ""), name: String(input.name ?? "") });
  return createChatUpload(ctx, { size: Number(input.size), type }, currentTime());
}

export async function discardChatFile(path: string): Promise<void> {
  const ctx = await chatContext();
  if (ctx && typeof path === "string") await discardChatUpload(ctx, path, currentTime());
}

export async function saveChatFileToChartAction(input: {
  messageId: string;
  patientId: string;
  recordType: string;
  title: string;
}): Promise<ChatResult<{ recordId: string }>> {
  const ctx = await chatContext();
  if (!ctx) return NOT_AVAILABLE;
  if (!isUuid(input.messageId) || !isUuid(input.patientId)) return { ok: false, message: "Choose a patient." };
  const result = await saveChatFileToChart(
    ctx,
    {
      messageId: input.messageId,
      patientId: input.patientId,
      recordType: String(input.recordType ?? ""),
      title: String(input.title ?? "").replace(/\s+/g, " "),
    },
    currentTime(),
  );
  if (result.ok) scheduleRealtimeBackup(ctx);
  return result;
}

/** Patient picker for tagging a message or filing a shared file. Names only. */
export async function findChatPatients(query: string): Promise<{ id: string; name: string; detail: string | null }[]> {
  const ctx = await chatContext();
  if (!ctx) return [];
  const rows = await searchPatients(ctx, String(query ?? "").slice(0, 80), currentTime());
  return rows.slice(0, 8).map((row) => ({ id: row.id, name: row.full_name, detail: row.birth_date }));
}
