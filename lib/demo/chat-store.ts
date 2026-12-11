import "server-only";

import type { ChatMessageRow, ChatRoomRow, MemberRole } from "@/types/database";
import { demoMembers } from "./clinic-registry";
import { placeholderPdf } from "./placeholder-pdf";
import { demoAdjustUsedBytes, demoLogAudit, demoSearchPatients, demoUsedBytes, type StoredFile } from "./staff-store";
import { CHAT_MIME, DEMO_MAX_CHAT_FILE_BYTES, MAX_CHAT_BODY, cleanFileName, isChatPathFor } from "@/lib/chat/rules";
import { SIGNED_URL_SECONDS } from "@/lib/records/rules";
import { getManilaDayRange } from "@/lib/time";

/**
 * In-memory twin of 027's chat tables and RPCs for demo mode (no Supabase).
 * Same rules and error codes. Resets each Manila day, like the staff store.
 * Everyone in it is fictional. In direct messages the other person "replies"
 * a few seconds later so the demo shows live updates.
 */

type UploadTicket = { clinicId: string; path: string; size: number; mime: string; expires: number };
type ViewTicket = { clinicId: string; path: string; expires: number; download: string | null };

type ClinicChat = {
  rooms: ChatRoomRow[];
  messages: ChatMessageRow[];
  reads: Map<string, string>;
  files: Map<string, StoredFile>;
};

type Store = {
  day: string;
  clinics: Map<string, ClinicChat>;
  uploads: Map<string, UploadTicket>;
  views: Map<string, ViewTicket>;
};

export class DemoChatError extends Error {}

const KEY = "__veltyDemoChatStore";
const holder = globalThis as unknown as Record<string, Store | undefined>;

function store(now: Date): Store {
  const day = getManilaDayRange(now).start;
  if (holder[KEY]?.day !== day) holder[KEY] = { day, clinics: new Map(), uploads: new Map(), views: new Map() };
  return holder[KEY];
}

function token(): string {
  return crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
}

type RosterEntry = { user_id: string; role: MemberRole; name: string };

export function demoChatRoster(clinicId: string): RosterEntry[] {
  const order = { owner: 0, doctor: 1, secretary: 2 } as const;
  return demoMembers(clinicId)
    .filter((member) => member.is_active)
    .map((member) => ({ user_id: member.user_id, role: member.role, name: member.display_name?.trim() || member.email }))
    .sort((a, b) => order[a.role] - order[b.role] || a.name.localeCompare(b.name));
}

function isMember(clinicId: string, userId: string): boolean {
  return demoChatRoster(clinicId).some((person) => person.user_id === userId);
}

function chat(clinicId: string, now: Date): ClinicChat {
  const s = store(now);
  let state = s.clinics.get(clinicId);
  if (!state) {
    state = seed(clinicId, now);
    s.clinics.set(clinicId, state);
  }
  return state;
}

function newRoom(clinicId: string, kind: ChatRoomRow["kind"], a: string | null, b: string | null, now: Date): ChatRoomRow {
  return { id: crypto.randomUUID(), clinic_id: clinicId, kind, user_a: a, user_b: b, last_message_at: null, created_at: now.toISOString() };
}

function message(room: ChatRoomRow, sender: string | null, body: string, at: Date, extra: Partial<ChatMessageRow> = {}): ChatMessageRow {
  return {
    id: crypto.randomUUID(),
    clinic_id: room.clinic_id,
    room_id: room.id,
    sender_id: sender,
    body,
    patient_id: null,
    file_path: null,
    file_name: null,
    file_size_bytes: null,
    file_mime: null,
    created_at: at.toISOString(),
    edited_at: null,
    deleted_at: null,
    ...extra,
  };
}

function directRoom(clinicId: string, me: string, other: string, now: Date): ChatRoomRow {
  const [a, b] = me < other ? [me, other] : [other, me];
  return newRoom(clinicId, "direct", a, b, now);
}

function seed(clinicId: string, now: Date): ClinicChat {
  const state: ClinicChat = { rooms: [], messages: [], reads: new Map(), files: new Map() };
  const general = newRoom(clinicId, "general", null, null, now);
  state.rooms.push(general);

  const roster = demoChatRoster(clinicId);
  const sales = roster.find((person) => person.name.startsWith("sales@"));
  const others = roster.filter((person) => person !== sales);
  const desk = others.find((person) => person.role === "secretary") ?? others[0];
  const doctor = others.find((person) => person.role === "doctor") ?? others.find((person) => person.role === "owner") ?? desk;
  if (!desk || !doctor) return state;

  const at = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60000);
  const patient = demoSearchPatients(clinicId, "", now)[0] ?? null;
  const filePath = `${clinicId}/chat/${crypto.randomUUID()}.pdf`;
  const pdf = placeholderPdf(["CBC result (sample)", "Fictional demo file shared in staff chat.", "Hemoglobin 13.2 g/dL  WBC 7.1"]);
  state.files.set(filePath, { bytes: pdf, mime: "application/pdf" });

  state.messages.push(
    message(general, desk.user_id, "Good morning po! Queue is open and online bookings are in.", at(95)),
    message(general, doctor.user_id, "Thanks! I'll start consults at 9:30.", at(80)),
    message(general, desk.user_id, "Lab results came in for this patient, sharing here.", at(42), {
      patient_id: patient?.id ?? null,
      file_path: filePath,
      file_name: "CBC result.pdf",
      file_size_bytes: pdf.byteLength,
      file_mime: "application/pdf",
    }),
    message(general, doctor.user_id, "Got it, I'll review before the consult.", at(38)),
  );
  general.last_message_at = at(38).toISOString();
  if (sales) {
    // The sales login has read General up to the lab result, and has one new direct message.
    state.reads.set(`${general.id}:${sales.user_id}`, at(40).toISOString());
    const dm = directRoom(clinicId, sales.user_id, doctor.user_id, now);
    state.rooms.push(dm);
    state.messages.push(message(dm, doctor.user_id, "Can we open 2 more slots this Saturday morning?", at(12)));
    dm.last_message_at = at(12).toISOString();
  }
  return state;
}

function visible(row: ChatMessageRow, now: Date): boolean {
  return row.created_at <= now.toISOString();
}

function canAccess(room: ChatRoomRow, me: string): boolean {
  return isMember(room.clinic_id, me) && (room.kind === "general" || room.user_a === me || room.user_b === me);
}

function roomFor(clinicId: string, me: string, roomId: string, now: Date): ChatRoomRow {
  const room = chat(clinicId, now).rooms.find((item) => item.id === roomId);
  if (!room || !canAccess(room, me)) throw new DemoChatError("not_found");
  return room;
}

function unreadIn(state: ClinicChat, room: ChatRoomRow, me: string, now: Date): number {
  const readAt = state.reads.get(`${room.id}:${me}`) ?? "";
  return state.messages.filter(
    (row) => row.room_id === room.id && !row.deleted_at && row.sender_id !== me && visible(row, now) && row.created_at > readAt,
  ).length;
}

function lastAt(state: ClinicChat, room: ChatRoomRow, now: Date): string | null {
  const rows = state.messages.filter((row) => row.room_id === room.id && visible(row, now));
  return rows.length ? rows[rows.length - 1].created_at : null;
}

export function demoChatRooms(clinicId: string, me: string, now: Date) {
  const state = chat(clinicId, now);
  return state.rooms
    .filter((room) => canAccess(room, me))
    .map((room) => ({
      room_id: room.id,
      kind: room.kind,
      other_user_id: room.kind === "direct" ? (room.user_a === me ? room.user_b : room.user_a) : null,
      last_message_at: lastAt(state, room, now),
      unread_count: unreadIn(state, room, me, now),
    }))
    .sort((a, b) =>
      a.kind !== b.kind ? (a.kind === "general" ? -1 : 1) : (b.last_message_at ?? "").localeCompare(a.last_message_at ?? ""),
    );
}

export function demoChatUnread(clinicId: string, me: string, now: Date): number {
  return demoChatRooms(clinicId, me, now).reduce((sum, room) => sum + room.unread_count, 0);
}

export function demoOpenDirect(clinicId: string, me: string, other: string, now: Date): string {
  if (other === me || !isMember(clinicId, other)) throw new DemoChatError("invalid_person");
  const state = chat(clinicId, now);
  const [a, b] = me < other ? [me, other] : [other, me];
  let room = state.rooms.find((item) => item.kind === "direct" && item.user_a === a && item.user_b === b);
  if (!room) {
    room = directRoom(clinicId, me, other, now);
    state.rooms.push(room);
  }
  return room.id;
}

export function demoChatMessages(
  clinicId: string,
  me: string,
  roomId: string,
  options: { before?: string | null; limit: number },
  now: Date,
): { rows: ChatMessageRow[]; hasMore: boolean } {
  roomFor(clinicId, me, roomId, now);
  const rows = chat(clinicId, now)
    .messages.filter((row) => row.room_id === roomId && visible(row, now) && (!options.before || row.created_at < options.before))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  return { rows: rows.slice(-options.limit), hasMore: rows.length > options.limit };
}

const REPLIES = ["Noted, thank you!", "Sige po, will do.", "Okay, on it.", "Thanks for the heads-up!"];

export function demoChatSend(
  clinicId: string,
  me: string,
  input: { roomId: string; body: string; patientId: string | null; filePath: string | null; fileName: string | null },
  quota: number,
  now: Date,
): ChatMessageRow {
  const room = roomFor(clinicId, me, input.roomId, now);
  const state = chat(clinicId, now);
  const body = input.body.trim();
  if (body.length > MAX_CHAT_BODY || (!body && !input.filePath)) throw new DemoChatError("invalid_body");
  if (input.patientId && !demoSearchPatients(clinicId, "", now).some((patient) => patient.id === input.patientId)) {
    throw new DemoChatError("invalid_patient");
  }
  let file: StoredFile | undefined;
  if (input.filePath) {
    if (!isChatPathFor(input.filePath, clinicId)) throw new DemoChatError("invalid_path");
    if (state.messages.some((row) => row.file_path === input.filePath)) throw new DemoChatError("already_saved");
    file = state.files.get(input.filePath);
    if (!file) throw new DemoChatError("upload_missing");
    if (demoUsedBytes(clinicId, now) > quota) throw new DemoChatError("over_quota");
  }
  const row = message(room, me, body, now, {
    patient_id: input.patientId,
    file_path: input.filePath,
    file_name: input.filePath ? cleanFileName(input.fileName ?? "") : null,
    file_size_bytes: file ? file.bytes.byteLength : null,
    file_mime: file ? file.mime : null,
  });
  state.messages.push(row);
  room.last_message_at = row.created_at;
  state.reads.set(`${room.id}:${me}`, row.created_at);
  if (file) {
    demoLogAudit(clinicId, "chat.file_shared", "chat_messages", row.id, { room: room.kind, mime: file.mime, size: file.bytes.byteLength }, now);
  }
  if (room.kind === "direct") {
    const other = room.user_a === me ? room.user_b : room.user_a;
    const reply = REPLIES[state.messages.length % REPLIES.length];
    state.messages.push(message(room, other, reply, new Date(now.getTime() + 4000)));
  }
  return row;
}

function ownMessage(clinicId: string, me: string, messageId: string, now: Date) {
  const state = chat(clinicId, now);
  const row = state.messages.find((item) => item.id === messageId && visible(item, now));
  if (!row || row.deleted_at) throw new DemoChatError("not_found");
  const room = roomFor(clinicId, me, row.room_id, now);
  return { state, row, room };
}

export function demoChatEdit(clinicId: string, me: string, messageId: string, body: string, now: Date): ChatMessageRow {
  const { row } = ownMessage(clinicId, me, messageId, now);
  if (row.sender_id !== me) throw new DemoChatError("forbidden");
  const text = body.trim();
  if (text.length > MAX_CHAT_BODY || (!text && !row.file_path)) throw new DemoChatError("invalid_body");
  row.body = text;
  row.edited_at = now.toISOString();
  return row;
}

export function demoChatDelete(clinicId: string, me: string, messageId: string, now: Date): void {
  const { state, row, room } = ownMessage(clinicId, me, messageId, now);
  const owner = demoChatRoster(clinicId).some((person) => person.user_id === me && person.role === "owner");
  if (row.sender_id !== me && !(room.kind === "general" && owner)) throw new DemoChatError("forbidden");
  row.body = "";
  row.patient_id = null;
  row.file_name = null;
  row.file_mime = null;
  row.deleted_at = now.toISOString();
  if (row.file_path) {
    const file = state.files.get(row.file_path);
    if (file) {
      state.files.delete(row.file_path);
      demoAdjustUsedBytes(clinicId, -file.bytes.byteLength, now);
    }
    demoLogAudit(clinicId, "chat.file_deleted", "chat_messages", row.id, { room: room.kind, size: row.file_size_bytes ?? 0 }, now);
  }
}

export function demoChatMarkRead(clinicId: string, me: string, roomId: string, now: Date): void {
  roomFor(clinicId, me, roomId, now);
  chat(clinicId, now).reads.set(`${roomId}:${me}`, now.toISOString());
}

export function demoChatCreateUpload(clinicId: string, path: string, size: number, mime: string, now: Date): string {
  if (!isChatPathFor(path, clinicId)) throw new DemoChatError("unknown");
  const key = token();
  store(now).uploads.set(key, { clinicId, path, size, mime, expires: now.getTime() + 2 * 3600000 });
  return key;
}

/** Receives the bytes for a signed demo upload (the stand-in for a storage PUT). */
export function demoChatReceiveUpload(key: string, bytes: Uint8Array, mime: string, now: Date): string | null {
  const s = store(now);
  const ticket = s.uploads.get(key);
  if (!ticket || ticket.expires < now.getTime()) return "upload_missing";
  if (bytes.byteLength !== ticket.size || bytes.byteLength > DEMO_MAX_CHAT_FILE_BYTES) return "upload_failed";
  if (mime !== ticket.mime || !(mime in CHAT_MIME)) return "file_type";
  const state = chat(ticket.clinicId, now);
  if (!state.files.has(ticket.path)) {
    state.files.set(ticket.path, { bytes, mime });
    demoAdjustUsedBytes(ticket.clinicId, bytes.byteLength, now);
  }
  s.uploads.delete(key);
  return null;
}

/** An upload that was never sent (or failed): drop it and give the space back. */
export function demoChatDiscardUpload(clinicId: string, path: string, now: Date): void {
  const state = chat(clinicId, now);
  if (state.messages.some((row) => row.file_path === path && !row.deleted_at)) return;
  const file = state.files.get(path);
  if (!file) return;
  state.files.delete(path);
  demoAdjustUsedBytes(clinicId, -file.bytes.byteLength, now);
}

function fileMessage(clinicId: string, me: string, messageId: string, now: Date) {
  const { state, row, room } = ownMessage(clinicId, me, messageId, now);
  const file = row.file_path ? state.files.get(row.file_path) : undefined;
  if (!row.file_path || !file) throw new DemoChatError("not_found");
  return { row, room, file };
}

/** Stand-in for a 15-minute signed URL to a chat file. */
export function demoChatFileUrl(clinicId: string, me: string, messageId: string, download: boolean, now: Date): string | null {
  try {
    const { row } = fileMessage(clinicId, me, messageId, now);
    const key = token();
    store(now).views.set(key, {
      clinicId,
      path: row.file_path!,
      expires: now.getTime() + SIGNED_URL_SECONDS * 1000,
      download: download ? (row.file_name ?? "file") : null,
    });
    return `/api/demo/chat-files/${key}`;
  } catch {
    return null;
  }
}

export function demoChatReadFile(key: string, now: Date): (StoredFile & { download: string | null }) | null {
  const ticket = store(now).views.get(key);
  if (!ticket || ticket.expires < now.getTime()) return null;
  const file = chat(ticket.clinicId, now).files.get(ticket.path);
  return file ? { ...file, download: ticket.download } : null;
}

/** For "Save to patient chart": the file and its message, after the access check. */
export function demoChatFile(clinicId: string, me: string, messageId: string, now: Date) {
  return fileMessage(clinicId, me, messageId, now);
}

export function demoChatSharedFiles(clinicId: string, me: string, now: Date): { row: ChatMessageRow; room: ChatRoomRow }[] {
  const state = chat(clinicId, now);
  return state.messages
    .filter((row) => row.file_path && !row.deleted_at && visible(row, now))
    .map((row) => ({ row, room: state.rooms.find((room) => room.id === row.room_id)! }))
    .filter(({ room }) => room && canAccess(room, me))
    .sort((a, b) => b.row.created_at.localeCompare(a.row.created_at));
}
