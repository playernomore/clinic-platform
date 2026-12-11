import type { PagesHandler } from "../../server/env";
import { error, json } from "../../server/http";
import { loadPropertyForRequest, serviceClient } from "../../server/supabase";
import { WIFI_PASSWORD_RULE } from "../../server/wifi";

const TOKEN = /^[0-9a-f]{48}$/;

type GuestLogin = {
  property_id: string;
  property_name: string;
  network_name: string | null;
  room_number: string | null;
  guest_name: string | null;
  username: string;
  password: string;
  valid_until: string;
  guest_can_change: boolean;
  devices_per_room: number;
};

const GUEST_ERRORS: Record<string, [string, number]> = {
  wifi_link_expired: ["This WiFi link has expired. Please ask the front desk.", 404],
  forbidden: ["This hotel manages WiFi passwords at the front desk.", 403],
  weak_password: ["Use 8 to 32 letters, numbers or ! @ # $ % * . _ -", 400],
  too_many_changes: ["You've changed the password many times. Please ask the front desk.", 429],
};

async function loadLogin(request: Request, env: Parameters<PagesHandler>[0]["env"], token: string) {
  const property = await loadPropertyForRequest(request, env);
  if (!property || !TOKEN.test(token)) return null;
  const { data } = await serviceClient(env).rpc("guest_wifi_login", { p_token: token });
  const row = (Array.isArray(data) ? data[0] : data) as GuestLogin | undefined;
  // A link only works on its own hotel's address.
  return row && row.property_id === property.id ? row : null;
}

function publicView(row: GuestLogin) {
  return {
    propertyName: row.property_name,
    networkName: row.network_name,
    roomNumber: row.room_number,
    guestName: row.guest_name,
    username: row.username,
    password: row.password,
    validUntil: row.valid_until,
    guestCanChange: row.guest_can_change,
    devices: row.devices_per_room,
  };
}

/** GET /api/wifi?t=<guest token>: the stay's WiFi login, for the guest's own page. */
export const onRequestGet: PagesHandler = async ({ request, env }) => {
  const token = new URL(request.url).searchParams.get("t") ?? "";
  const row = await loadLogin(request, env, token);
  if (!row) return error(GUEST_ERRORS.wifi_link_expired[0], 404);
  return json(publicView(row), 200, { "x-robots-tag": "noindex" });
};

/**
 * POST /api/wifi { t, password } sets the guest's own password;
 * { t, regenerate: true } rolls a new random one. Devices on the old
 * password are signed out when the router next syncs (about a minute).
 */
export const onRequestPost: PagesHandler = async ({ request, env }) => {
  let body: { t?: unknown; password?: unknown; regenerate?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error("Bad request.", 400);
  }
  const token = typeof body.t === "string" ? body.t : "";
  const row = await loadLogin(request, env, token);
  if (!row) return error(GUEST_ERRORS.wifi_link_expired[0], 404);
  let password: string | null = null;
  if (body.regenerate !== true) {
    if (typeof body.password !== "string" || !WIFI_PASSWORD_RULE.test(body.password)) {
      return error(GUEST_ERRORS.weak_password[0], 400);
    }
    password = body.password;
  }
  const { error: rpcError } = await serviceClient(env).rpc("guest_set_wifi_password", { p_token: token, p_password: password });
  if (rpcError) {
    const [message, status] = GUEST_ERRORS[rpcError.message] ?? ["Couldn't change the password. Please try again.", 400];
    return error(message, status);
  }
  const fresh = await loadLogin(request, env, token);
  return fresh ? json(publicView(fresh)) : error(GUEST_ERRORS.wifi_link_expired[0], 404);
};
