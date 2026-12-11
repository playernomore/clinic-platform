"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Download, ExternalLink, FileSpreadsheet, FileText, Loader2, Pencil, Trash2, UserRound } from "lucide-react";

import { deleteChatMessage, editChatMessage } from "@/app/app/chat/actions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { MAX_CHAT_BODY } from "@/lib/chat/rules";
import type { ChatFile, ChatMessage } from "@/lib/chat/types";
import { formatManilaTime } from "@/lib/format";
import { formatBytes } from "@/lib/records/rules";
import { cn } from "@/lib/utils";
import { SaveToChart } from "./save-to-chart";

const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" });
const dayLabel = new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", weekday: "long", month: "long", day: "numeric" });

function dayHeading(iso: string, today: string, yesterday: string): string {
  const key = dayKey.format(new Date(iso));
  if (key === today) return "Today";
  if (key === yesterday) return "Yesterday";
  return dayLabel.format(new Date(iso));
}

type Props = {
  messages: ChatMessage[];
  /** Owners may remove any message in General. */
  canModerate: boolean;
  onChanged: () => void;
};

export function MessageList({ messages, canModerate, onChanged }: Props) {
  const [now] = useState(() => Date.now());
  const today = dayKey.format(new Date(now));
  const yesterday = dayKey.format(new Date(now - 86400000));

  return (
    <ol className="space-y-1" aria-label="Messages">
      {messages.map((message, i) => {
        const prev = messages[i - 1];
        const newDay = !prev || dayKey.format(new Date(prev.createdAt)) !== dayKey.format(new Date(message.createdAt));
        const grouped =
          !newDay &&
          prev.senderId === message.senderId &&
          new Date(message.createdAt).getTime() - new Date(prev.createdAt).getTime() < 5 * 60000;
        return (
          <li key={message.id}>
            {newDay && (
              <div className="my-4 flex items-center gap-3 text-xs font-medium text-muted-foreground">
                <span className="h-px flex-1 bg-border" />
                {dayHeading(message.createdAt, today, yesterday)}
                <span className="h-px flex-1 bg-border" />
              </div>
            )}
            <Message message={message} grouped={grouped} canModerate={canModerate} onChanged={onChanged} />
          </li>
        );
      })}
    </ol>
  );
}

function Message({
  message,
  grouped,
  canModerate,
  onChanged,
}: {
  message: ChatMessage;
  grouped: boolean;
  canModerate: boolean;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.body);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function save() {
    startTransition(async () => {
      const result = await editChatMessage(message.id, draft);
      if (!result.ok) return setError(result.message);
      setError(null);
      setEditing(false);
      onChanged();
    });
  }

  function remove() {
    const what = message.file ? "this message and its file" : "this message";
    if (!window.confirm(`Delete ${what}? This can't be undone.`)) return;
    startTransition(async () => {
      const result = await deleteChatMessage(message.id);
      if (!result.ok) return setError(result.message);
      onChanged();
    });
  }

  const canDelete = !message.deleted && (message.mine || canModerate);

  return (
    <div className={cn("group flex flex-col", message.mine ? "items-end" : "items-start", !grouped && "mt-3")}>
      {!grouped && (
        <p className={cn("mb-1 px-1 text-xs text-muted-foreground", message.mine && "text-right")}>
          <span className="font-medium text-foreground">{message.mine ? "You" : message.senderName}</span> ·{" "}
          {formatManilaTime(message.createdAt)}
        </p>
      )}
      <div className={cn("flex max-w-[min(36rem,88%)] items-end gap-1", message.mine && "flex-row-reverse")}>
        <div
          className={cn(
            "min-w-0 rounded-2xl px-3 py-2 text-sm",
            message.deleted
              ? "border border-dashed bg-transparent text-muted-foreground italic"
              : message.mine
                ? "bg-primary text-primary-foreground"
                : "bg-muted",
          )}
        >
          {message.deleted ? (
            "Message deleted"
          ) : editing ? (
            <div className="w-[min(28rem,70vw)] space-y-2">
              <Textarea
                value={draft}
                maxLength={MAX_CHAT_BODY}
                rows={3}
                onChange={(event) => setDraft(event.target.value)}
                className="bg-background text-foreground"
                aria-label="Edit message"
                autoFocus
              />
              <div className="flex justify-end gap-2">
                <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
                <Button type="button" size="sm" variant="secondary" onClick={save} disabled={pending}>
                  {pending && <Loader2 className="animate-spin" aria-hidden />} Save
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {message.patient && (
                <Link
                  href={`/app/patients/${message.patient.id}`}
                  className={cn(
                    "inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
                    message.mine ? "bg-primary-foreground/15 hover:bg-primary-foreground/25" : "bg-background hover:bg-accent",
                  )}
                >
                  <UserRound className="size-3 shrink-0" aria-hidden />
                  <span className="truncate">{message.patient.name}</span>
                </Link>
              )}
              {message.file && <Attachment messageId={message.id} file={message.file} mine={message.mine} />}
              {message.body && <p className="break-words whitespace-pre-wrap">{message.body}</p>}
              {message.editedAt && <p className="text-[11px] opacity-70">Edited</p>}
            </div>
          )}
        </div>
        {!message.deleted && !editing && (
          <div
            className={cn(
              "shrink-0 opacity-100 transition-opacity sm:flex sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100",
              // Phones: only your own messages show their buttons (owners moderate General on a computer).
              message.mine ? "flex" : "hidden",
            )}
          >
            {message.mine && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="size-7 p-0"
                aria-label="Edit message"
                onClick={() => {
                  setDraft(message.body);
                  setEditing(true);
                }}
              >
                <Pencil className="size-3.5" aria-hidden />
              </Button>
            )}
            {canDelete && (
              <Button type="button" size="sm" variant="ghost" className="size-7 p-0" aria-label="Delete message" onClick={remove} disabled={pending}>
                <Trash2 className="size-3.5" aria-hidden />
              </Button>
            )}
          </div>
        )}
      </div>
      {message.file?.chartable && !message.deleted && (
        <div className={cn("mt-0.5 flex gap-1", message.mine && "justify-end")}>
          <SaveToChart messageId={message.id} fileName={message.file.name} isImage={message.file.isImage} taggedPatient={message.patient} />
        </div>
      )}
      {error && <p className="mt-1 px-1 text-xs text-destructive">{error}</p>}
    </div>
  );
}

function FileIcon({ mime }: { mime: string }) {
  const Icon = /sheet|excel/.test(mime) ? FileSpreadsheet : FileText;
  return <Icon className="size-8 shrink-0" aria-hidden />;
}

export function Attachment({ messageId, file, mine }: { messageId: string; file: ChatFile; mine: boolean }) {
  const href = `/api/chat/files/${messageId}`;
  return (
    <div className="space-y-1.5">
      {file.isImage && (
        <a href={`${href}?mode=open`} target="_blank" rel="noreferrer" className="block">
          {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URLs, not optimisable */}
          <img
            src={`${href}?mode=preview`}
            alt={file.name}
            loading="lazy"
            className="max-h-64 max-w-full rounded-lg border bg-background object-contain"
          />
        </a>
      )}
      <div
        className={cn(
          "flex items-center gap-2 rounded-lg border p-2",
          mine ? "border-primary-foreground/25 bg-primary-foreground/10" : "bg-background",
        )}
      >
        {!file.isImage && <FileIcon mime={file.mime} />}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{file.name}</p>
          <p className="text-xs opacity-70">{formatBytes(file.size)}</p>
        </div>
        <a
          href={`${href}?mode=open`}
          target="_blank"
          rel="noreferrer"
          className="rounded p-1 hover:bg-black/10"
          aria-label={`Open ${file.name}`}
          title="Open"
        >
          <ExternalLink className="size-4" aria-hidden />
        </a>
        <a href={`${href}?mode=download`} className="rounded p-1 hover:bg-black/10" aria-label={`Download ${file.name}`} title="Download">
          <Download className="size-4" aria-hidden />
        </a>
      </div>
    </div>
  );
}
