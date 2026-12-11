import type { PagesHandler } from "../../server/env";
import { error, json } from "../../server/http";
import { cleanFileName, contentDisposition, MAX_STAFF_FILE_BYTES, sniffStaffFile } from "../../server/staff-files";
import { loadPropertyForRequest, serviceClient, staffForProperty } from "../../server/supabase";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Staff file sharing (internal only), with the staff member's Supabase token
 * as `Authorization: Bearer`:
 *
 *   POST   /api/staff-files            multipart: file, channel_id?, caption?
 *          No channel_id: the property's shared Files area. With one: posted
 *          in that chat. Stored in R2 under properties/<id>/staff-files/.
 *   GET    /api/staff-files?id=<uuid>  the file, if the caller may see it.
 *   DELETE /api/staff-files?id=<uuid>  uploader, owner or manager.
 */
export const onRequestPost: PagesHandler = async ({ request, env }) => {
  const property = await loadPropertyForRequest(request, env);
  if (!property) return error("no_property", 404);
  const staff = await staffForProperty(request, env, property.id);
  if (!staff) return error("Sign in as staff to share files.", 403);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return error("Please choose the file again.", 400);
  }
  const file = form.get("file");
  const channelId = String(form.get("channel_id") ?? "") || null;
  const caption = String(form.get("caption") ?? "").slice(0, 4000);
  if (channelId && !UUID.test(channelId)) return error("Unknown chat.", 400);
  if (!file || typeof file === "string" || file.size === 0) return error("Choose a file to share.", 400);
  if (file.size > MAX_STAFF_FILE_BYTES) return error("Files must be under 20 MB.", 400);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffStaffFile(bytes, file.name);
  if (!kind) return error("Share photos, PDF, Word, Excel, PowerPoint, text or CSV files.", 400);
  const name = cleanFileName(file.name, kind.ext);

  const db = serviceClient(env);
  const { data: reserved } = await db.rpc("reserve_storage", { p_property_id: property.id, p_bytes: bytes.byteLength });
  if (reserved !== true) return error("Your package's storage is full. Delete old files or upgrade your package.", 507);

  const key = `properties/${property.id}/staff-files/${crypto.randomUUID()}.${kind.ext}`;
  const release = async () => {
    await env.VELTY_BUCKET.delete(key).catch(() => undefined);
    await db.rpc("reserve_storage", { p_property_id: property.id, p_bytes: -bytes.byteLength });
  };
  try {
    await env.VELTY_BUCKET.put(key, bytes.buffer as ArrayBuffer, {
      httpMetadata: { contentType: kind.mime },
      customMetadata: { property_id: property.id, kind: "staff_file", uploaded_by: staff.userId },
    });
  } catch {
    await release();
    return error("Upload failed. Please try again.", 502);
  }

  const { data, error: rpcError } = await db.rpc("add_staff_file", {
    p_property_id: property.id,
    p_user_id: staff.userId,
    p_channel_id: channelId,
    p_key: key,
    p_file_name: name,
    p_mime_type: kind.mime,
    p_size_bytes: bytes.byteLength,
    p_caption: caption || null,
  });
  if (rpcError) {
    await release();
    return error(rpcError.message === "forbidden" ? "You can't post in that chat." : "Couldn't share the file.", 400);
  }
  return json(data, 201);
};

export const onRequestGet: PagesHandler = async ({ request, env }) => {
  const url = new URL(request.url);
  const id = url.searchParams.get("id") ?? "";
  if (!UUID.test(id)) return error("not_found", 404);
  const property = await loadPropertyForRequest(request, env);
  if (!property) return error("not_found", 404);
  const staff = await staffForProperty(request, env, property.id);
  if (!staff) return error("forbidden", 403);

  const { data } = await serviceClient(env).rpc("staff_file_for_user", { p_file_id: id, p_user_id: staff.userId });
  const row = (data as { property_id: string; r2_key: string; file_name: string; mime_type: string }[] | null)?.[0];
  if (!row || row.property_id !== property.id) return error("not_found", 404);
  const object = await env.VELTY_BUCKET.get(row.r2_key);
  if (!object) return error("not_found", 404);
  const inline = row.mime_type.startsWith("image/") && url.searchParams.get("download") !== "1";
  return new Response(object.body, {
    headers: {
      "content-type": row.mime_type,
      "content-disposition": contentDisposition(row.file_name, inline),
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
};

export const onRequestDelete: PagesHandler = async ({ request, env }) => {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!UUID.test(id)) return error("not_found", 404);
  const property = await loadPropertyForRequest(request, env);
  if (!property) return error("not_found", 404);
  const staff = await staffForProperty(request, env, property.id);
  if (!staff) return error("forbidden", 403);

  const db = serviceClient(env);
  const { data, error: rpcError } = await db.rpc("remove_staff_file", { p_file_id: id, p_user_id: staff.userId });
  if (rpcError) {
    return rpcError.message === "forbidden"
      ? error("Only the person who shared it, a manager or the owner can remove this file.", 403)
      : error("not_found", 404);
  }
  const row = (data as { r2_key: string; size_bytes: number }[] | null)?.[0];
  if (row?.r2_key.startsWith(`properties/${property.id}/staff-files/`)) {
    await env.VELTY_BUCKET.delete(row.r2_key).catch(() => undefined);
    await db.rpc("reserve_storage", { p_property_id: property.id, p_bytes: -row.size_bytes });
  }
  return new Response(null, { status: 204 });
};
