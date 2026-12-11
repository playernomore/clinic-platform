import type { ChatRoomKind, MemberRole } from "@/types/database";

/** Shapes the chat UI works with (027). Built by lib/chat/data.ts from Supabase or the demo store. */

export type ChatPerson = { userId: string; role: MemberRole; name: string };

export type ChatRoomSummary = {
  id: string;
  kind: ChatRoomKind;
  /** Direct rooms: the other person. */
  other: ChatPerson | null;
  lastMessageAt: string | null;
  unread: number;
};

export type ChatOverview = {
  me: string;
  people: ChatPerson[];
  rooms: ChatRoomSummary[];
  generalId: string;
};

export type ChatFile = {
  name: string;
  size: number;
  mime: string;
  isImage: boolean;
  /** PDF or image: can be filed into a patient chart. */
  chartable: boolean;
};

export type ChatMessage = {
  id: string;
  roomId: string;
  senderId: string | null;
  senderName: string;
  mine: boolean;
  body: string;
  createdAt: string;
  editedAt: string | null;
  deleted: boolean;
  patient: { id: string; name: string } | null;
  file: ChatFile | null;
};

export type ChatThread = { messages: ChatMessage[]; hasMore: boolean };

export type SharedFile = {
  messageId: string;
  roomId: string;
  roomLabel: string;
  senderName: string;
  createdAt: string;
  patient: { id: string; name: string } | null;
  file: ChatFile;
};

export type ChatResult<T = object> = ({ ok: true } & T) | { ok: false; message: string };
