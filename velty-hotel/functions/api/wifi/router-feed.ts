import type { PagesHandler } from "../../../server/env";
import { error, json } from "../../../server/http";
import { loadPropertyForRequest, serviceClient } from "../../../server/supabase";
import { buildMikrotikScript, routerKey, type RouterLogin } from "../../../server/wifi";

/**
 * GET /api/wifi/router-feed with `Authorization: Bearer <router key>` (made in
 * /setup): every guest WiFi login that should work right now. The router pulls
 * this every minute, so it needs no open port behind the resort's NAT.
 *   ?format=json      (default) for Omada / UniFi / RADIUS adapters
 *   ?format=mikrotik  a RouterOS 7 script to /import (see README)
 */
export const onRequestGet: PagesHandler = async ({ request, env }) => {
  const property = await loadPropertyForRequest(request, env);
  if (!property) return error("no_property", 404);
  const key = routerKey(request);
  if (!key) return error("router_key_required", 401);
  const { data, error: rpcError } = await serviceClient(env).rpc("wifi_router_feed", { p_property_id: property.id, p_key: key });
  if (rpcError) return error(rpcError.message === "forbidden" ? "bad_router_key" : "unavailable", rpcError.message === "forbidden" ? 403 : 503);
  const logins = (data ?? []) as RouterLogin[];
  const format = new URL(request.url).searchParams.get("format");
  if (format === "mikrotik") {
    return new Response(buildMikrotikScript(logins, "velty-guest", logins[0]?.devices ?? 3), {
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    });
  }
  return json({ property: property.slug, generatedAt: new Date().toISOString(), logins });
};
