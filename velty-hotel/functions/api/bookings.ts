import type { PagesHandler } from "../../server/env";
import { PUBLIC_RPC_ERRORS, error, intParam, isIsoDate, json, sniffImage } from "../../server/http";
import { loadPropertyForRequest, serviceClient } from "../../server/supabase";
import { verifyTurnstile } from "../../server/turnstile";

const MAX_RECEIPT_BYTES = 8 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function text(form: FormData, key: string, max: number): string {
  const value = form.get(key);
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/**
 * POST /api/bookings (multipart/form-data): a direct booking with its GCash /
 * Maya / QR Ph deposit screenshot. The screenshot goes to R2 (VELTY_BUCKET)
 * under properties/<id>/deposits/, then create_direct_booking() holds a room.
 * 0% platform commission: the guest pays the property directly.
 */
export const onRequestPost: PagesHandler = async ({ request, env }) => {
  const property = await loadPropertyForRequest(request, env);
  if (!property) return error("no_property", 404);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return error("Please send the booking form again.", 400);
  }
  // Bot check first, before any upload or room hold.
  const check = await verifyTurnstile({
    token: text(form, "cf-turnstile-response", 2048) || null,
    secret: env.TURNSTILE_SECRET_KEY,
    host: request.headers.get("host") ?? new URL(request.url).host,
    remoteIp: request.headers.get("cf-connecting-ip"),
  });
  if (!check.ok) return error(check.message, check.status);

  const roomTypeId = text(form, "room_type_id", 40);
  const checkIn = text(form, "check_in", 10);
  const checkOut = text(form, "check_out", 10);
  const adults = intParam(text(form, "adults", 3), 1, 30);
  const children = intParam(text(form, "children", 3) || "0", 0, 30);
  const scPwd = intParam(text(form, "sc_pwd_count", 3) || "0", 0, 60);
  const receipt = form.get("deposit_receipt");
  if (!UUID.test(roomTypeId) || !isIsoDate(checkIn) || !isIsoDate(checkOut) || adults === null || children === null || scPwd === null) {
    return error("Please check the dates and guest count.", 400);
  }
  if (!receipt || typeof receipt === "string") return error("Please attach your deposit screenshot.", 400);
  if (receipt.size === 0 || receipt.size > MAX_RECEIPT_BYTES) return error("The screenshot must be under 8 MB.", 400);

  const bytes = new Uint8Array(await receipt.arrayBuffer());
  const kind = sniffImage(bytes);
  if (!kind) return error("The screenshot must be a JPG, PNG, WEBP or HEIC image.", 400);

  const db = serviceClient(env);
  const { data: reserved } = await db.rpc("reserve_storage", { p_property_id: property.id, p_bytes: bytes.byteLength });
  if (reserved !== true) return error("This property can't take uploads right now. Please message them directly.", 507);

  const key = `properties/${property.id}/deposits/${crypto.randomUUID()}.${kind.ext}`;
  const release = async () => {
    await env.VELTY_BUCKET.delete(key).catch(() => undefined);
    await db.rpc("reserve_storage", { p_property_id: property.id, p_bytes: -bytes.byteLength });
  };

  try {
    await env.VELTY_BUCKET.put(key, bytes.buffer as ArrayBuffer, {
      httpMetadata: { contentType: kind.mime },
      customMetadata: { property_id: property.id, kind: "deposit_receipt" },
    });
  } catch {
    await release();
    return error("Upload failed. Please try again.", 502);
  }

  const { data: booking, error: rpcError } = await db.rpc("create_direct_booking", {
    p_property_id: property.id,
    p_room_type_id: roomTypeId,
    p_check_in: checkIn,
    p_check_out: checkOut,
    p_adults: adults,
    p_children: children,
    p_sc_pwd_count: scPwd,
    p_guest_name: text(form, "guest_name", 120),
    p_guest_email: text(form, "guest_email", 254),
    p_guest_phone: text(form, "guest_phone", 40),
    p_guest_nationality: text(form, "guest_nationality", 60),
    p_deposit_receipt_r2_key: key,
  });
  if (rpcError || !booking) {
    await release();
    const message = rpcError ? PUBLIC_RPC_ERRORS[rpcError.message] : undefined;
    return error(message ?? "We couldn't save your booking. Please try again.", message ? 409 : 500);
  }

  const b = booking as { booking_code: string; net_total: number; check_in_date: string; check_out_date: string };
  return json(
    {
      bookingCode: b.booking_code,
      status: "pending_deposit",
      checkIn: b.check_in_date,
      checkOut: b.check_out_date,
      total: Number(b.net_total),
      depositDue: Math.round(Number(b.net_total) * property.deposit_percent) / 100,
    },
    201,
  );
};
