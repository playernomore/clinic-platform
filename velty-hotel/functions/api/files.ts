import type { PagesHandler } from "../../server/env";
import { error } from "../../server/http";
import { serviceClient, staffForProperty } from "../../server/supabase";

const KEY = /^properties\/([0-9a-f-]{36})\/(deposits|guest-ids)\/[0-9a-f-]{36}\.(jpg|png|webp|heic)$/;

/**
 * GET /api/files?key=properties/<id>/deposits/<file> with the staff member's
 * Supabase access token as `Authorization: Bearer`. Deposit screenshots and
 * guest IDs are private: only active staff of that property can open them.
 */
export const onRequestGet: PagesHandler = async ({ request, env }) => {
  const key = new URL(request.url).searchParams.get("key") ?? "";
  const match = KEY.exec(key);
  if (!match) return error("not_found", 404);
  const staff = await staffForProperty(request, env, match[1]);
  // Deposit screenshots and guest IDs are front desk material, not housekeeping's.
  if (!staff || staff.role === "housekeeping") return error("forbidden", 403);
  // Only files a booking actually points at.
  const { data } = await serviceClient(env)
    .from("bookings")
    .select("id")
    .eq("property_id", match[1])
    .or(`deposit_receipt_r2_key.eq."${key}",guest_id_r2_key.eq."${key}"`)
    .limit(1);
  if (!data?.length) return error("not_found", 404);
  const object = await env.VELTY_BUCKET.get(key);
  if (!object) return error("not_found", 404);
  return new Response(object.body, {
    headers: {
      "content-type": object.httpMetadata?.contentType ?? "application/octet-stream",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'",
    },
  });
};
