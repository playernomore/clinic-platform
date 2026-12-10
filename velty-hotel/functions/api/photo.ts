import type { PagesHandler } from "../../server/env";
import { serviceClient } from "../../server/supabase";

const KEY = /^properties\/([0-9a-f-]{36})\/photos\/[0-9a-f-]{36}\.(jpg|png|webp)$/;

/**
 * GET /api/photo?key=properties/<id>/photos/<file>: public room photos for the
 * booking page. Only keys listed on a room type are served, so deposit
 * screenshots and guest IDs can never leak through this route.
 */
export const onRequestGet: PagesHandler = async ({ request, env }) => {
  const key = new URL(request.url).searchParams.get("key") ?? "";
  const match = KEY.exec(key);
  if (!match) return new Response("Not found", { status: 404 });
  const { data: listed } = await serviceClient(env).rpc("is_public_room_photo", { p_property_id: match[1], p_key: key });
  if (listed !== true) return new Response("Not found", { status: 404 });
  const object = await env.VELTY_BUCKET.get(key);
  if (!object) return new Response("Not found", { status: 404 });
  return new Response(object.body, {
    headers: {
      "content-type": object.httpMetadata?.contentType ?? "image/jpeg",
      // Keys are random and never reused, so the image can be cached hard.
      "cache-control": "public, max-age=86400, immutable",
      "x-content-type-options": "nosniff",
    },
  });
};
