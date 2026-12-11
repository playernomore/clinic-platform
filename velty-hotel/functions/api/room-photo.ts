import type { PagesHandler } from "../../server/env";
import { error, json, sniffImage } from "../../server/http";
import { loadPropertyForRequest, serviceClient, staffForProperty } from "../../server/supabase";

const MAX_BYTES = 8 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MESSAGES: Record<string, string> = {
  photo_limit_reached: "A room type can have up to 8 photos. Delete one first.",
  room_type_not_found: "That room type no longer exists.",
};

/**
 * POST /api/room-photo (multipart: room_type_id, file) and
 * DELETE /api/room-photo?key=… with an owner's or manager's Supabase token.
 * Photos live in R2 under properties/<id>/photos/ and are listed in
 * room_types.photos_r2_keys; /api/photo serves them publicly.
 */
export const onRequestPost: PagesHandler = async ({ request, env }) => {
  const property = await loadPropertyForRequest(request, env);
  if (!property) return error("no_property", 404);
  const staff = await staffForProperty(request, env, property.id);
  if (!staff || (staff.role !== "owner" && staff.role !== "manager")) return error("Only owners and managers can add photos.", 403);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return error("Please choose the photo again.", 400);
  }
  const roomTypeId = String(form.get("room_type_id") ?? "");
  const file = form.get("file");
  if (!UUID.test(roomTypeId)) return error("Unknown room type.", 400);
  if (!file || typeof file === "string" || file.size === 0) return error("Choose a photo.", 400);
  if (file.size > MAX_BYTES) return error("The photo must be under 8 MB.", 400);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffImage(bytes);
  if (!kind || kind.ext === "heic") return error("Use a JPG, PNG or WEBP photo (HEIC doesn't show in most browsers).", 400);

  const db = serviceClient(env);
  const { data: reserved } = await db.rpc("reserve_storage", { p_property_id: property.id, p_bytes: bytes.byteLength });
  if (reserved !== true) return error("Your package's storage is full. Delete old files or upgrade your package.", 507);

  const key = `properties/${property.id}/photos/${crypto.randomUUID()}.${kind.ext}`;
  const release = async () => {
    await env.VELTY_BUCKET.delete(key).catch(() => undefined);
    await db.rpc("reserve_storage", { p_property_id: property.id, p_bytes: -bytes.byteLength });
  };
  try {
    await env.VELTY_BUCKET.put(key, bytes.buffer as ArrayBuffer, {
      httpMetadata: { contentType: kind.mime },
      customMetadata: { property_id: property.id, room_type_id: roomTypeId, kind: "room_photo" },
    });
  } catch {
    await release();
    return error("Upload failed. Please try again.", 502);
  }
  const { data: keys, error: rpcError } = await db.rpc("add_room_photo", {
    p_room_type_id: roomTypeId,
    p_property_id: property.id,
    p_key: key,
  });
  if (rpcError) {
    await release();
    return error(MESSAGES[rpcError.message] ?? "Couldn't save the photo.", 400);
  }
  return json({ key, photos: keys }, 201);
};

export const onRequestDelete: PagesHandler = async ({ request, env }) => {
  const property = await loadPropertyForRequest(request, env);
  if (!property) return error("no_property", 404);
  const staff = await staffForProperty(request, env, property.id);
  if (!staff || (staff.role !== "owner" && staff.role !== "manager")) return error("Only owners and managers can remove photos.", 403);

  const key = new URL(request.url).searchParams.get("key") ?? "";
  if (!key.startsWith(`properties/${property.id}/photos/`)) return error("not_found", 404);
  const db = serviceClient(env);
  const { data: removed } = await db.rpc("remove_room_photo", { p_property_id: property.id, p_key: key });
  if (removed !== true) return error("not_found", 404);
  const head = await env.VELTY_BUCKET.head(key).catch(() => null);
  await env.VELTY_BUCKET.delete(key).catch(() => undefined);
  if (head?.size) await db.rpc("reserve_storage", { p_property_id: property.id, p_bytes: -head.size });
  return json({ removed: key });
};
