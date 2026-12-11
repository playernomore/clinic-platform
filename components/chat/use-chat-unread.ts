"use client";

import { useCallback, useEffect, useState } from "react";

import { unreadChatCount } from "@/app/app/chat/actions";
import { createClient } from "@/lib/supabase/client";

export type ChatNavState = {
  clinicId: string;
  mode: "supabase" | "demo";
  unread: number;
  /** Package A owner without the add-on: the link opens the locked preview; nothing to count. */
  locked?: boolean;
};

/**
 * Unread staff chat messages for the nav badge. Supabase: re-counts on
 * Realtime changes to chat_messages (RLS-filtered) plus a slow poll. Demo:
 * polls. The chat page fires "velty:chat-read" after marking a room read.
 */
export function useChatUnread(state: ChatNavState | null): number {
  const [unread, setUnread] = useState(state?.unread ?? 0);
  const clinicId = state && !state.locked ? state.clinicId : null;
  const mode = state?.mode ?? null;

  const refresh = useCallback(async () => {
    try {
      setUnread(await unreadChatCount());
    } catch {
      // Keep the last count; the next poll retries.
    }
  }, []);

  useEffect(() => {
    if (!clinicId || !mode) return;
    let cancelled = false;
    let debounce: number | undefined;
    const pollMs = mode === "demo" ? 15000 : 60000;
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, pollMs);

    let removeChannel: (() => void) | undefined;
    if (mode === "supabase") {
      const supabase = createClient();
      const channel = supabase
        .channel(`chat-unread:${clinicId}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "chat_messages", filter: `clinic_id=eq.${clinicId}` }, () => {
          window.clearTimeout(debounce);
          debounce = window.setTimeout(() => !cancelled && void refresh(), 500);
        })
        .subscribe();
      removeChannel = () => void supabase.removeChannel(channel);
    }
    const onRead = () => void refresh();
    window.addEventListener("velty:chat-read", onRead);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.clearTimeout(debounce);
      window.removeEventListener("velty:chat-read", onRead);
      removeChannel?.();
    };
  }, [clinicId, mode, refresh]);

  return unread;
}
