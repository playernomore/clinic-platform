import type { PagesHandler } from "../../server/env";
import { PUBLIC_RPC_ERRORS, error, intParam, isIsoDate, json } from "../../server/http";
import { loadPropertyForRequest, serviceClient } from "../../server/supabase";

/** GET /api/availability?check_in=YYYY-MM-DD&check_out=YYYY-MM-DD&adults=2&children=0 */
export const onRequestGet: PagesHandler = async ({ request, env }) => {
  const property = await loadPropertyForRequest(request, env);
  if (!property) return error("no_property", 404);
  const q = new URL(request.url).searchParams;
  const checkIn = q.get("check_in");
  const checkOut = q.get("check_out");
  const adults = intParam(q.get("adults") ?? "2", 1, 30);
  const children = intParam(q.get("children") ?? "0", 0, 30);
  if (!isIsoDate(checkIn) || !isIsoDate(checkOut) || adults === null || children === null) {
    return error(PUBLIC_RPC_ERRORS.invalid_dates, 400);
  }
  const { data, error: rpcError } = await serviceClient(env).rpc("search_availability", {
    p_property_id: property.id,
    p_check_in: checkIn,
    p_check_out: checkOut,
    p_adults: adults,
    p_children: children,
  });
  if (rpcError) return error(PUBLIC_RPC_ERRORS[rpcError.message] ?? "Could not check availability.", 400);
  return json({ checkIn, checkOut, adults, children, roomTypes: data ?? [] });
};
