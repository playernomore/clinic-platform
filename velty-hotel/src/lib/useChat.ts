import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

import type { ChatMessage, ChatOverviewRow, DirectoryEntry } from "./chat";

let topicSeq = 0;
/** Realtime topics must be unique per client, and several screens subscribe at once. */
function topic(prefix: string): string {
  topicSeq += 1;
  return `${prefix}-${topicSeq}-${Math.random().toString(36).slice(2, 8)}`;
}

function useDebounced(fn: () => void, ms = 250) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(fn);
  useEffect(() => {
    latest.current = fn;
  });
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  return useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => latest.current(), ms);
  }, [ms]);
}

/**
 * The chats this person can see, with unread counts, kept live: any new
 * message or channel at the property (RLS filters the feed) refreshes it.
 */
export function useChatOverview(supabase: SupabaseClient, propertyId: string) {
  const [rows, setRows] = useState<ChatOverviewRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchRows = useCallback(() => supabase.rpc("chat_overview", { p_property_id: propertyId }), [supabase, propertyId]);
  const apply = useCallback(({ data, error }: Awaited<ReturnType<typeof fetchRows>>) => {
    if (error) setError(error.message);
    else {
      setError(null);
      setRows((data ?? []) as ChatOverviewRow[]);
      setLoaded(true);
    }
  }, []);
  const reload = useCallback(async () => apply(await fetchRows()), [apply, fetchRows]);
  const refresh = useDebounced(() => void reload());

  useEffect(() => {
    fetchRows().then(apply);
    const channel = supabase
      .channel(topic(`chat-overview-${propertyId}`))
      .on("postgres_changes", { event: "*", schema: "public", table: "chat_messages", filter: `property_id=eq.${propertyId}` }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "chat_channels", filter: `property_id=eq.${propertyId}` }, refresh)
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [supabase, propertyId, fetchRows, apply, refresh]);

  const unreadTotal = rows.reduce((n, r) => n + r.unread, 0);
  return { rows, loaded, error, reload, unreadTotal };
}

export function useChatDirectory(supabase: SupabaseClient, propertyId: string) {
  const [people, setPeople] = useState<DirectoryEntry[]>([]);
  const fetchPeople = useCallback(
    () => supabase.rpc("chat_directory", { p_property_id: propertyId }).then(({ data }) => (data ?? []) as DirectoryEntry[]),
    [supabase, propertyId],
  );
  const reload = useCallback(async () => setPeople(await fetchPeople()), [fetchPeople]);
  useEffect(() => {
    fetchPeople().then(setPeople);
  }, [fetchPeople]);
  return { people, reload };
}

const PAGE = 100;
const MESSAGE_COLUMNS = "id, channel_id, sender_id, body, file_id, created_at, deleted_at, file:staff_files(id, file_name, mime_type, size_bytes, uploaded_by)";

/**
 * The latest messages of one chat, oldest first, kept live; marks the chat
 * read as they arrive. Mount once per chat (give the component a key).
 */
export function useChatMessages(supabase: SupabaseClient, channelId: string, onRead?: () => void) {
  const onReadRef = useRef(onRead);
  useEffect(() => {
    onReadRef.current = onRead;
  });
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchPage = useCallback(
    () =>
      supabase
        .from("chat_messages")
        .select(MESSAGE_COLUMNS)
        .eq("channel_id", channelId)
        .order("created_at", { ascending: false })
        .limit(PAGE),
    [supabase, channelId],
  );
  const apply = useCallback(
    async ({ data, error }: Awaited<ReturnType<typeof fetchPage>>) => {
      if (error) {
        setError(error.message);
        return;
      }
      setError(null);
      setMessages(((data ?? []) as unknown as ChatMessage[]).reverse());
      setLoaded(true);
      await supabase.rpc("mark_chat_read", { p_channel_id: channelId });
      onReadRef.current?.();
    },
    [supabase, channelId],
  );
  const reload = useCallback(async () => apply(await fetchPage()), [apply, fetchPage]);
  const refresh = useDebounced(() => void reload(), 150);

  useEffect(() => {
    fetchPage().then(apply);
    const channel = supabase
      .channel(topic(`chat-${channelId}`))
      .on("postgres_changes", { event: "*", schema: "public", table: "chat_messages", filter: `channel_id=eq.${channelId}` }, refresh)
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [supabase, channelId, fetchPage, apply, refresh]);

  return { messages, loaded, error, reload };
}
