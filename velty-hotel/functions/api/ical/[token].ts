import type { PagesHandler } from "../../../server/env";
import { buildBlockedCalendar, type BlockedRange } from "../../../server/ical";
import { serviceClient } from "../../../server/supabase";

/**
 * GET /api/ical/<room_types.ical_export_token>(.ics): live feed of the dates a
 * room type is fully booked, for Airbnb / Agoda / Booking.com calendar import.
 * The token is the secret; an unknown token gets the same 404 as a bad one.
 */
export const onRequestGet: PagesHandler<"token"> = async ({ params, env }) => {
  const raw = String(params.token ?? "").replace(/\.ics$/i, "");
  if (!/^[A-Za-z0-9]{32,128}$/.test(raw)) return new Response("Not found", { status: 404 });

  const { data, error } = await serviceClient(env).rpc("ical_blocked_ranges", { p_token: raw });
  if (error) return new Response("Calendar unavailable", { status: 503 });
  const rows = (data ?? []) as Array<BlockedRange & { property_name: string; room_type_name: string; room_type_id: string }>;

  // No rows can mean "nothing blocked" or "unknown token"; tell them apart.
  let name = rows[0] ? `${rows[0].property_name} – ${rows[0].room_type_name}` : null;
  let uidPrefix = rows[0]?.room_type_id ?? null;
  if (!name) {
    const { data: type } = await serviceClient(env)
      .from("room_types")
      .select("id, name, properties(name)")
      .eq("ical_export_token", raw)
      .maybeSingle();
    if (!type) return new Response("Not found", { status: 404 });
    const t = type as unknown as { id: string; name: string; properties: { name: string } | null };
    name = `${t.properties?.name ?? "VELTY Hotel"} – ${t.name}`;
    uidPrefix = t.id;
  }

  const body = buildBlockedCalendar({ calendarName: name, uidPrefix: uidPrefix ?? raw.slice(0, 12), ranges: rows });
  return new Response(body, {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": 'inline; filename="velty-hotel.ics"',
      "cache-control": "public, max-age=300",
    },
  });
};
