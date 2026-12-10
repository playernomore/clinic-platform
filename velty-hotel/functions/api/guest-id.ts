import type { PagesHandler } from "../../server/env";
import { error, json, sniffImage } from "../../server/http";
import { loadPropertyForRequest, serviceClient, staffForProperty } from "../../server/supabase";

const MAX_BYTES = 8 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /api/guest-id (multipart: booking_id, file) with the staff member's
 * Supabase token. Stores a photo of the guest's ID (or OSCA / PWD card) in R2
 * under properties/<id>/guest-ids/ and links it to the booking, replacing and
 * deleting any earlier photo. Front desk, managers and owners only.
 */
export const onRequestPost: PagesHandler = async ({ request, env }) => {
  const property = await loadPropertyForRequest(request, env);
  if (!property) return error("no_property", 404);
  const staff = await staffForProperty(request, env, property.id);
  if (!staff || staff.role === "housekeeping") return error("Only the front desk can upload guest IDs.", 403);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return error("Please choose the photo again.", 400);
  }
  const bookingId = String(form.get("booking_id") ?? "");
  const file = form.get("file");
  if (!UUID.test(bookingId)) return error("Unknown booking.", 400);
  if (!file || typeof file === "string" || file.size === 0) return error("Choose a photo of the ID.", 400);
  if (file.size > MAX_BYTES) return error("The photo must be under 8 MB.", 400);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffImage(bytes);
  if (!kind) return error("The photo must be a JPG, PNG, WEBP or HEIC image.", 400);

  const db = serviceClient(env);
  const { data: reserved } = await db.rpc("reserve_storage", { p_property_id: property.id, p_bytes: bytes.byteLength });
  if (reserved !== true) return error("This property's storage is full.", 507);

  const key = `properties/${property.id}/guest-ids/${crypto.randomUUID()}.${kind.ext}`;
  const release = async () => {
    await env.VELTY_BUCKET.delete(key).catch(() => undefined);
    await db.rpc("reserve_storage", { p_property_id: property.id, p_bytes: -bytes.byteLength });
  };
  try {
    await env.VELTY_BUCKET.put(key, bytes.buffer as ArrayBuffer, {
      httpMetadata: { contentType: kind.mime },
      customMetadata: { property_id: property.id, booking_id: bookingId, kind: "guest_id", uploaded_by: staff.userId },
    });
  } catch {
    await release();
    return error("Upload failed. Please try again.", 502);
  }

  const { data: previous, error: rpcError } = await db.rpc("attach_guest_id", {
    p_booking_id: bookingId,
    p_property_id: property.id,
    p_key: key,
  });
  if (rpcError) {
    await release();
    return error(rpcError.message === "booking_not_found" ? "Unknown booking." : "Couldn't save the ID.", 400);
  }

  // Remove the photo this one replaces and give its space back.
  if (typeof previous === "string" && previous.startsWith(`properties/${property.id}/guest-ids/`)) {
    const old = await env.VELTY_BUCKET.head(previous).catch(() => null);
    await env.VELTY_BUCKET.delete(previous).catch(() => undefined);
    if (old?.size) await db.rpc("reserve_storage", { p_property_id: property.id, p_bytes: -old.size });
  }
  return json({ key }, 201);
};
