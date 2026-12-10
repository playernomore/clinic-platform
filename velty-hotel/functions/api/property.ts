import type { PagesHandler } from "../../server/env";
import { error, json } from "../../server/http";
import { loadPropertyForRequest, serviceClient } from "../../server/supabase";

/**
 * GET /api/property: the property this subdomain belongs to, its room types,
 * and the public Supabase settings the staff screens sign in with.
 */
export const onRequestGet: PagesHandler = async ({ request, env }) => {
  const property = await loadPropertyForRequest(request, env);
  if (!property) return error("no_property", 404);
  const { data: roomTypes, error: rtError } = await serviceClient(env)
    .from("room_types")
    .select("id, name, base_capacity, max_capacity, weekday_rate, weekend_rate, extra_pax_rate, photos_r2_keys")
    .eq("property_id", property.id)
    .order("weekday_rate");
  if (rtError) return error("unavailable", 503);
  return json({
    property,
    roomTypes: roomTypes ?? [],
    supabase: { url: env.SUPABASE_URL, anonKey: env.SUPABASE_ANON_KEY },
    turnstileSiteKey: env.TURNSTILE_SITE_KEY ?? null,
  });
};
