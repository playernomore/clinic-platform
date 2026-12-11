"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { loadChat, markChatRead } from "@/app/app/chat/actions";
import type { ChatOverview, ChatThread } from "@/lib/chat/types";
import { createClient } from "@/lib/supabase/client";

export type LiveStatus = "connecting" | "live" | "polling" | "offline";

type Options = {
  clinicId: string;
  /** "demo" has no Realtime: it polls the in-memory store every 3 seconds. */
  mode: "supabase" | "demo";
  roomId: string;
  initialOverview: ChatOverview;
  initialThread: ChatThread;
  /** /app/chat: on phones only the room list shows, so the open room is not marked read. */
  listView?: boolean;
};

/**
 * The room list and the open room, kept live. With Supabase it listens to
 * Realtime changes on chat_messages for this clinic (RLS keeps direct
 * messages private) and re-reads through a server action, with a slow safety
 * poll. The open room is marked read while the page is visible.
 */
export function useLiveChat({ clinicId, mode, roomId, initialOverview, initialThread, listView = false }: Options) {
  const [overview, setOverview] = useState(initialOverview);
  const [thread, setThread] = useState(initialThread);
  const [status, setStatus] = useState<LiveStatus>(mode === "demo" ? "polling" : "connecting");
  const inFlight = useRef(false);
  const again = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlight.current) {
      again.current = true;
      return;
    }
    inFlight.current = true;
    try {
      do {
        again.current = false;
        const result = await loadChat(roomId);
        if (result) {
          setOverview(result.overview);
          if (result.thread) setThread(result.thread);
        }
      } while (again.current);
    } catch {
      setStatus((current) => (current === "live" ? current : "offline"));
    } finally {
      inFlight.current = false;
    }
  }, [roomId]);

  // Mark the open room read when it has unread messages and the tab is visible.
  const unreadHere = overview.rooms.find((room) => room.id === roomId)?.unread ?? 0;
  useEffect(() => {
    if (!unreadHere || document.hidden) return;
    if (listView && !window.matchMedia("(min-width: 768px)").matches) return;
    let cancelled = false;
    void markChatRead(roomId).then(() => {
      if (cancelled) return;
      setOverview((current) => ({
        ...current,
        rooms: current.rooms.map((room) => (room.id === roomId ? { ...room, unread: 0 } : room)),
      }));
      window.dispatchEvent(new Event("velty:chat-read"));
    });
    return () => {
      cancelled = true;
    };
  }, [roomId, unreadHere, listView]);

  useEffect(() => {
    let cancelled = false;
    let pollMs = mode === "demo" ? 3000 : 30000;
    let pollTimer: number | undefined;
    let debounce: number | undefined;

    const poll = () => {
      pollTimer = window.setTimeout(async () => {
        if (!document.hidden) await refresh();
        if (!cancelled) poll();
      }, pollMs);
    };

    let removeChannel: (() => void) | undefined;
    if (mode === "supabase") {
      const supabase = createClient();
      const channel = supabase
        .channel(`chat:${clinicId}:${roomId}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "chat_messages", filter: `clinic_id=eq.${clinicId}` },
          () => {
            window.clearTimeout(debounce);
            debounce = window.setTimeout(refresh, 150);
          },
        )
        .subscribe((state) => {
          if (cancelled) return;
          if (state === "SUBSCRIBED") {
            setStatus("live");
            pollMs = 30000;
            void refresh();
          } else if (state === "CHANNEL_ERROR" || state === "TIMED_OUT" || state === "CLOSED") {
            setStatus("offline");
            pollMs = 5000;
          }
        });
      removeChannel = () => void supabase.removeChannel(channel);
    }

    poll();
    const onVisible = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onVisible);

    return () => {
      cancelled = true;
      window.clearTimeout(pollTimer);
      window.clearTimeout(debounce);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onVisible);
      removeChannel?.();
    };
  }, [clinicId, mode, roomId, refresh]);

  return { overview, thread, status, refresh };
}
