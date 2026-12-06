"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { loadQueue } from "@/app/app/queue/actions";
import type { QueueItem } from "@/lib/queue/rules";
import { createClient } from "@/lib/supabase/client";

export type LiveStatus = "connecting" | "live" | "polling" | "offline";

type Options = {
  clinicId: string;
  /** "demo" has no Realtime: it polls the in-memory store every 2 seconds. */
  mode: "supabase" | "demo";
  initialItems: QueueItem[];
  serverTime: string;
};

/**
 * Today's queue, kept live. With Supabase it listens to Realtime changes on
 * appointments for this clinic (RLS-filtered) and re-reads the queue through
 * a server action, with a slow safety poll; if the channel drops it polls
 * every 5 seconds and shows "Reconnecting".
 */
export function useLiveQueue({ clinicId, mode, initialItems, serverTime }: Options) {
  const [items, setItems] = useState(initialItems);
  const [status, setStatus] = useState<LiveStatus>(mode === "demo" ? "polling" : "connecting");
  const [now, setNow] = useState(() => new Date(serverTime).getTime());
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const result = await loadQueue();
      if (result) {
        setItems(result.items);
        setNow(new Date(result.serverTime).getTime());
      }
    } catch {
      setStatus((current) => (current === "live" ? current : "offline"));
    } finally {
      inFlight.current = false;
    }
  }, []);

  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(tick);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let pollMs = mode === "demo" ? 2000 : 30000;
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
        .channel(`queue:${clinicId}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "appointments", filter: `clinic_id=eq.${clinicId}` },
          () => {
            window.clearTimeout(debounce);
            debounce = window.setTimeout(refresh, 200);
          },
        )
        .subscribe((state) => {
          if (cancelled) return;
          if (state === "SUBSCRIBED") {
            setStatus("live");
            pollMs = 30000;
            void refresh(); // catch anything missed while connecting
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
  }, [clinicId, mode, refresh]);

  return { items, setItems, status, now, refresh };
}
