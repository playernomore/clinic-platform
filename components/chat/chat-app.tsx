"use client";

import { useLayoutEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, FolderOpen, Hash, Loader2, Lock } from "lucide-react";

import { loadOlderMessages, openDirectChat } from "@/app/app/chat/actions";
import { Button } from "@/components/ui/button";
import { ROLE_LABEL, initials, personLabel } from "@/lib/chat/rules";
import type { ChatOverview, ChatPerson, ChatThread } from "@/lib/chat/types";
import { formatManilaTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Composer } from "./composer";
import { MessageList } from "./message-list";
import { useLiveChat, type LiveStatus } from "./use-live-chat";

type Props = {
  clinicId: string;
  mode: "supabase" | "demo";
  roomId: string;
  /** Phones: /app/chat shows the room list, /app/chat/[roomId] the conversation. */
  view: "list" | "room";
  isOwner: boolean;
  initialOverview: ChatOverview;
  initialThread: ChatThread;
  maxBytes: number;
  usedBytes: number;
  quotaBytes: number;
};

export function ChatApp(props: Props) {
  const { overview, thread, status, refresh } = useLiveChat({
    clinicId: props.clinicId,
    mode: props.mode,
    roomId: props.roomId,
    initialOverview: props.initialOverview,
    initialThread: props.initialThread,
    listView: props.view === "list",
  });
  const room = overview.rooms.find((item) => item.id === props.roomId);
  const title = room?.kind === "direct" && room.other ? personLabel(room.other.name) : "General";

  return (
    <div className="flex h-[calc(100dvh-12rem)] min-h-[26rem] overflow-hidden rounded-xl border bg-background sm:h-[calc(100dvh-16.5rem)]">
      <aside
        className={cn(
          "w-full shrink-0 flex-col border-r md:flex md:w-72",
          props.view === "list" ? "flex" : "hidden",
        )}
      >
        <Sidebar overview={overview} activeRoomId={props.roomId} />
      </aside>
      <section className={cn("min-w-0 flex-1 flex-col md:flex", props.view === "room" ? "flex" : "hidden")}>
        <header className="flex items-center gap-2 border-b px-3 py-2">
          <Button asChild variant="ghost" size="sm" className="size-8 p-0 md:hidden" aria-label="All conversations">
            <Link href="/app/chat">
              <ArrowLeft aria-hidden />
            </Link>
          </Button>
          {room?.kind === "direct" && room.other ? (
            <Avatar name={room.other.name} />
          ) : (
            <span className="grid size-8 place-items-center rounded-full bg-muted">
              <Hash className="size-4" aria-hidden />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-semibold">{title}</h2>
            <p className="flex items-center gap-1 truncate text-xs text-muted-foreground">
              {room?.kind === "direct" ? (
                <>
                  <Lock className="size-3" aria-hidden /> Only you and {title} can see this
                </>
              ) : (
                "Everyone on your clinic staff"
              )}
            </p>
          </div>
          <LiveBadge status={status} />
        </header>
        <Conversation
          key={props.roomId}
          roomId={props.roomId}
          thread={thread}
          canModerate={props.isOwner && room?.kind === "general"}
          onChanged={refresh}
        />
        <Composer
          key={`composer-${props.roomId}`}
          roomId={props.roomId}
          placeholder={room?.kind === "direct" ? `Message ${title}` : "Message everyone"}
          maxBytes={props.maxBytes}
          usedBytes={props.usedBytes}
          quotaBytes={props.quotaBytes}
          demo={props.mode === "demo"}
          onSent={refresh}
        />
      </section>
    </div>
  );
}

function Conversation({
  roomId,
  thread,
  canModerate,
  onChanged,
}: {
  roomId: string;
  thread: ChatThread;
  canModerate: boolean;
  onChanged: () => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const lastId = useRef<string | null>(null);
  const [older, setOlder] = useState<ChatThread["messages"]>([]);
  const [olderHasMore, setOlderHasMore] = useState<boolean | null>(null);
  const [loading, startLoading] = useTransition();

  // Older pages stay above the live latest page; drop any overlap.
  const latestIds = new Set(thread.messages.map((message) => message.id));
  const messages = [...older.filter((message) => !latestIds.has(message.id)), ...thread.messages];
  const hasMore = olderHasMore ?? thread.hasMore;

  useLayoutEffect(() => {
    const el = scroller.current;
    const newest = thread.messages[thread.messages.length - 1]?.id ?? null;
    if (el && newest !== lastId.current && (nearBottom.current || lastId.current === null)) {
      el.scrollTop = el.scrollHeight;
    }
    lastId.current = newest;
  }, [thread.messages]);

  function loadOlder() {
    const first = messages[0];
    if (!first) return;
    const el = scroller.current;
    const before = el ? el.scrollHeight - el.scrollTop : 0;
    startLoading(async () => {
      const page = await loadOlderMessages(roomId, first.createdAt);
      if (!page) return;
      setOlder((current) => [...page.messages, ...current]);
      setOlderHasMore(page.hasMore);
      requestAnimationFrame(() => {
        if (el) el.scrollTop = el.scrollHeight - before;
      });
    });
  }

  return (
    <div
      ref={scroller}
      className="flex-1 overflow-y-auto px-3 py-2 sm:px-4"
      onScroll={(event) => {
        const el = event.currentTarget;
        nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
      }}
    >
      {hasMore && (
        <div className="py-2 text-center">
          <Button type="button" variant="outline" size="sm" onClick={loadOlder} disabled={loading}>
            {loading && <Loader2 className="animate-spin" aria-hidden />} Show earlier messages
          </Button>
        </div>
      )}
      {messages.length === 0 ? (
        <div className="grid h-full place-items-center text-center text-sm text-muted-foreground">
          <p>
            No messages yet.
            <br />
            Say hello, or attach a lab result to share it.
          </p>
        </div>
      ) : (
        <MessageList messages={messages} canModerate={canModerate} onChanged={onChanged} />
      )}
    </div>
  );
}

function Sidebar({ overview, activeRoomId }: { overview: ChatOverview; activeRoomId: string }) {
  const general = overview.rooms.find((room) => room.kind === "general");
  const roomByPerson = new Map(overview.rooms.filter((room) => room.other).map((room) => [room.other!.userId, room]));
  const people = overview.people
    .filter((person) => person.userId !== overview.me)
    .sort((a, b) => {
      const ra = roomByPerson.get(a.userId)?.lastMessageAt ?? "";
      const rb = roomByPerson.get(b.userId)?.lastMessageAt ?? "";
      return rb.localeCompare(ra);
    });

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b px-3 py-2">
        <h2 className="font-semibold">Conversations</h2>
        <Button asChild variant="ghost" size="sm">
          <Link href="/app/chat/files">
            <FolderOpen aria-hidden /> Files
          </Link>
        </Button>
      </div>
      <nav className="flex-1 overflow-y-auto p-2" aria-label="Conversations">
        {general && (
          <RoomLink
            href={`/app/chat/${general.id}`}
            active={general.id === activeRoomId}
            unread={general.unread}
            icon={
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted">
                <Hash className="size-4" aria-hidden />
              </span>
            }
            title="General"
            subtitle="Everyone on staff"
            time={general.lastMessageAt}
          />
        )}
        <p className="mt-4 mb-1 px-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">Direct messages</p>
        {people.length === 0 && <p className="px-2 text-sm text-muted-foreground">Add staff in Settings → Staff to message them.</p>}
        {people.map((person) => {
          const room = roomByPerson.get(person.userId);
          return room ? (
            <RoomLink
              key={person.userId}
              href={`/app/chat/${room.id}`}
              active={room.id === activeRoomId}
              unread={room.unread}
              icon={<Avatar name={person.name} />}
              title={personLabel(person.name)}
              subtitle={ROLE_LABEL[person.role]}
              time={room.lastMessageAt}
            />
          ) : (
            <StartDirect key={person.userId} person={person} />
          );
        })}
      </nav>
    </div>
  );
}

function RoomLink({
  href,
  active,
  unread,
  icon,
  title,
  subtitle,
  time,
}: {
  href: string;
  active: boolean;
  unread: number;
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  time: string | null;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn("flex items-center gap-2 rounded-lg px-2 py-2 hover:bg-accent", active && "bg-accent")}
    >
      {icon}
      <span className="min-w-0 flex-1">
        <span className={cn("block truncate text-sm", unread > 0 ? "font-semibold" : "font-medium")}>{title}</span>
        <span className="block truncate text-xs text-muted-foreground">{subtitle}</span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        {time && <span className="text-[11px] text-muted-foreground">{formatManilaTime(time)}</span>}
        {unread > 0 && (
          <span className="min-w-5 rounded-full bg-primary px-1.5 text-center text-[11px] leading-5 font-semibold text-primary-foreground">
            {unread > 99 ? "99+" : unread}
            <span className="sr-only"> unread</span>
          </span>
        )}
      </span>
    </Link>
  );
}

function StartDirect({ person }: { person: ChatPerson }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await openDirectChat(person.userId);
          if (result.ok) router.push(`/app/chat/${result.roomId}`);
          else setError(result.message);
        })
      }
      className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-accent"
    >
      <Avatar name={person.name} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{personLabel(person.name)}</span>
        <span className="block truncate text-xs text-muted-foreground">{error ?? ROLE_LABEL[person.role]}</span>
      </span>
      {pending && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden />}
    </button>
  );
}

function Avatar({ name }: { name: string }) {
  return (
    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary" aria-hidden>
      {initials(name)}
    </span>
  );
}

function LiveBadge({ status }: { status: LiveStatus }) {
  const label = { connecting: "Connecting…", live: "Live", polling: "Demo · auto-refresh", offline: "Reconnecting…" }[status];
  return (
    <span className="hidden items-center gap-1.5 text-xs text-muted-foreground sm:flex">
      <span
        className={cn(
          "size-2 rounded-full",
          status === "live" || status === "polling" ? "bg-emerald-500" : status === "offline" ? "bg-amber-500" : "bg-muted-foreground",
        )}
        aria-hidden
      />
      {label}
    </span>
  );
}
