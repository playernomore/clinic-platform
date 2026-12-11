// Pure helpers for staff chat and files. No imports, so node --test can load
// this file directly (tests/chat.test.mjs).

export type StaffRoleName = "owner" | "manager" | "frontdesk" | "housekeeping";

export type ChatOverviewRow = {
  channel_id: string;
  kind: "channel" | "direct";
  name: string | null;
  allowed_roles: StaffRoleName[] | null;
  dm_user_ids: string[] | null;
  last_message_at: string;
  unread: number;
};

export type DirectoryEntry = { user_id: string; role: StaffRoleName; display_name: string };

export type StaffFileRow = {
  id: string;
  property_id: string;
  channel_id: string | null;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  uploaded_by: string | null;
  created_at: string;
};

export type ChatMessage = {
  id: string;
  channel_id: string;
  sender_id: string | null;
  body: string | null;
  file_id: string | null;
  created_at: string;
  deleted_at: string | null;
  file: Pick<StaffFileRow, "id" | "file_name" | "mime_type" | "size_bytes" | "uploaded_by"> | null;
};

export const ROLE_LABEL: Record<StaffRoleName, string> = {
  owner: "Owner",
  manager: "Manager",
  frontdesk: "Front desk",
  housekeeping: "Housekeeping",
};

/** What a chat is called in the list: the channel name, or the colleague's name for a DM. */
export function chatTitle(row: Pick<ChatOverviewRow, "kind" | "name" | "dm_user_ids">, me: string, names: Map<string, string>): string {
  if (row.kind === "channel") return row.name ?? "Channel";
  const other = row.dm_user_ids?.find((id) => id !== me) ?? me;
  return names.get(other) ?? "Former staff";
}

/** Who can read a channel, for the header ("Everyone" or "Owner, Manager, Front desk"). */
export function audienceLabel(roles: StaffRoleName[] | null): string {
  if (!roles) return "Everyone";
  const order: StaffRoleName[] = ["owner", "manager", "frontdesk", "housekeeping"];
  return order.filter((r) => roles.includes(r)).map((r) => ROLE_LABEL[r]).join(", ");
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** A short badge for a file type in lists and chat bubbles. */
export function fileBadge(mime: string): string {
  if (mime.startsWith("image/")) return "IMG";
  if (mime === "application/pdf") return "PDF";
  if (mime.includes("wordprocessingml")) return "DOC";
  if (mime.includes("spreadsheetml") || mime.startsWith("text/csv")) return "XLS";
  if (mime.includes("presentationml")) return "PPT";
  return "TXT";
}

/** Browsers can show these images; HEIC (iPhone) downloads instead. */
export function isPreviewableImage(mime: string): boolean {
  return /^image\/(jpeg|png|webp|gif)$/.test(mime);
}

const MANILA = "Asia/Manila";

/** Manila calendar day of a timestamp, YYYY-MM-DD. */
export function manilaDay(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: MANILA, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

/** "Today", "Yesterday" or "Wed, 10 Dec" for a day divider, relative to `now`. */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const day = manilaDay(iso);
  const today = manilaDay(now.toISOString());
  const yesterday = manilaDay(new Date(now.getTime() - 86_400_000).toISOString());
  if (day === today) return "Today";
  if (day === yesterday) return "Yesterday";
  return new Intl.DateTimeFormat("en-PH", { timeZone: MANILA, weekday: "short", day: "numeric", month: "short" }).format(new Date(iso));
}

export function timeLabel(iso: string): string {
  return new Intl.DateTimeFormat("en-PH", { timeZone: MANILA, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

/** Messages in time order, split by Manila day, for day dividers. */
export function groupByDay<T extends { created_at: string }>(messages: T[]): { day: string; items: T[] }[] {
  const groups: { day: string; items: T[] }[] = [];
  for (const m of messages) {
    const day = manilaDay(m.created_at);
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.items.push(m);
    else groups.push({ day, items: [m] });
  }
  return groups;
}

/** Uploader, owners and managers may remove a file or message. */
export function canRemove(authorId: string | null, me: string, role: StaffRoleName): boolean {
  return authorId === me || role === "owner" || role === "manager";
}
