/**
 * /api/receipts — supplier delivery receipts in Cloudflare R2 (VELTY_BUCKET).
 *
 * POST multipart/form-data { store_id, file }  -> { key, bytes }
 *   Owner or pharmacist only. Bytes are reserved against stores.storage_limit_bytes
 *   before the upload and released again if R2 refuses it.
 * GET ?key=stores/<store_id>/receipts/...      -> the file
 *   Any active member of that store.
 *
 * Objects are keyed by store: stores/<store_id>/receipts/<yyyy-mm>/<uuid>.<ext>
 */
import { bearer, getMemberRole, getUserId, json, serviceRpc } from "../_lib/supabase";
import type { Env, PagesFunction } from "../_lib/types";

const MAX_BYTES = 15 * 1024 * 1024;
const TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "application/pdf": "pdf",
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^stores\/([0-9a-f-]{36})\/receipts\/\d{4}-\d{2}\/[0-9a-f-]{36}\.(jpg|png|webp|heic|pdf)$/i;

async function authorize(env: Env, request: Request, storeId: string, roles: string[]): Promise<{ userId: string } | Response> {
  const token = bearer(request);
  if (!token) return json({ error: "Sign in first." }, 401);
  const userId = await getUserId(env, token);
  if (!userId) return json({ error: "Your session has expired. Sign in again." }, 401);
  const role = await getMemberRole(env, token, storeId, userId);
  if (!role || !roles.includes(role)) return json({ error: "You do not have access to this store's receipts." }, 403);
  return { userId };
}

export const onRequestPost: PagesFunction = async ({ request, env }) => {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json({ error: "Send the file as multipart/form-data." }, 400);
  }
  const storeId = String(form.get("store_id") ?? "");
  const file = form.get("file");
  if (!UUID.test(storeId)) return json({ error: "Missing store." }, 400);
  if (!file || typeof file === "string") return json({ error: "Attach a photo or PDF." }, 400);
  const ext = TYPES[file.type];
  if (!ext) return json({ error: "Only JPG, PNG, WebP, HEIC or PDF files are accepted." }, 415);
  if (file.size <= 0 || file.size > MAX_BYTES) return json({ error: "Files must be between 1 byte and 15 MB." }, 413);

  const auth = await authorize(env, request, storeId, ["owner", "pharmacist"]);
  if (auth instanceof Response) return auth;

  const reserved = await serviceRpc<boolean>(env, "reserve_store_storage", { p_store_id: storeId, p_bytes: file.size });
  if (!reserved) return json({ error: "Your plan's receipt storage is full. Ask your VELTY rep about more space." }, 507);

  const month = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit" }).format(new Date());
  const key = `stores/${storeId}/receipts/${month}/${crypto.randomUUID()}.${ext}`;
  try {
    await env.VELTY_BUCKET.put(key, file.stream(), {
      httpMetadata: { contentType: file.type },
      customMetadata: { store_id: storeId, uploaded_by: auth.userId, original_name: file.name.slice(0, 200) },
    });
  } catch (e) {
    await serviceRpc(env, "release_store_storage", { p_store_id: storeId, p_bytes: file.size }).catch(() => undefined);
    return json({ error: `Upload failed: ${e instanceof Error ? e.message : String(e)}` }, 502);
  }
  return json({ key, bytes: file.size }, 201);
};

export const onRequestGet: PagesFunction = async ({ request, env }) => {
  const key = new URL(request.url).searchParams.get("key") ?? "";
  const match = KEY.exec(key);
  if (!match) return json({ error: "Unknown file." }, 404);

  const auth = await authorize(env, request, match[1], ["owner", "pharmacist", "cashier"]);
  if (auth instanceof Response) return auth;

  const object = await env.VELTY_BUCKET.get(key);
  if (!object) return json({ error: "File not found." }, 404);
  return new Response(object.body, {
    headers: {
      "content-type": object.httpMetadata?.contentType ?? "application/octet-stream",
      "content-length": String(object.size),
      "cache-control": "private, max-age=300",
      "content-disposition": "inline",
      "x-content-type-options": "nosniff",
    },
  });
};
