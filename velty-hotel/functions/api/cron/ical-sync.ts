import type { PagesHandler } from "../../../server/env";
import { parseIcalEvents } from "../../../server/ical-parse";
import { json } from "../../../server/http";
import { serviceClient } from "../../../server/supabase";

const MAX_FEED_BYTES = 2 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 10_000;
/** Rooms per run, to stay inside the Function's time and subrequest limits. */
const BATCH = 25;

type Target = { room_id: string; property_id: string; ical_import_url: string };

async function fetchFeed(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { "user-agent": "VELTY-Hotel-iCal/1.0", accept: "text/calendar, text/plain;q=0.9" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const length = Number(res.headers.get("content-length") ?? 0);
  if (length > MAX_FEED_BYTES) throw new Error("feed too large");
  const text = await res.text();
  if (text.length > MAX_FEED_BYTES) throw new Error("feed too large");
  if (!text.includes("BEGIN:VCALENDAR")) throw new Error("not an iCal feed");
  return text;
}

/**
 * POST /api/cron/ical-sync with `Authorization: Bearer <CRON_SECRET>`. Called
 * every 15 minutes by cron-worker/. Pulls each room's Airbnb / Agoda /
 * Booking.com calendar and applies it with sync_ical_blocks(), least recently
 * synced rooms first.
 */
export const onRequestPost: PagesHandler = async ({ request, env }) => {
  const secret = env.CRON_SECRET;
  const auth = request.headers.get("authorization") ?? "";
  if (!secret || secret.length < 24 || auth !== `Bearer ${secret}`) return json({ error: "unauthorized" }, 401);

  const db = serviceClient(env);
  const { data, error } = await db.rpc("ical_import_targets");
  if (error) return json({ error: "targets_unavailable" }, 503);
  const targets = ((data ?? []) as Target[]).slice(0, BATCH);

  const results = [];
  for (const t of targets) {
    try {
      const events = parseIcalEvents(await fetchFeed(t.ical_import_url));
      const { data: summary, error: syncError } = await db.rpc("sync_ical_blocks", { p_room_id: t.room_id, p_events: events });
      results.push({ room_id: t.room_id, ...(syncError ? { error: syncError.message } : (summary as object)) });
    } catch (e) {
      const message = e instanceof Error ? e.message : "fetch failed";
      await db.rpc("sync_ical_blocks", { p_room_id: t.room_id, p_events: null, p_error: message });
      results.push({ room_id: t.room_id, error: message });
    }
  }
  return json({ synced: results.length, results });
};
