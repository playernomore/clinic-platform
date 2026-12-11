import type { PagesHandler } from "../../../server/env";
import { error, json, sniffImage } from "../../../server/http";
import { loadPropertyForRequest, serviceClient, staffForProperty } from "../../../server/supabase";

const MAX_BYTES = 8 * 1024 * 1024;
const METHODS = new Set(["gcash", "qr_ph", "maya", "bank"]);

/**
 * POST /api/billing/proof?property=<slug> (multipart: tier, cycle, amount,
 * method, reference, file) with the OWNER's Supabase token. Stores the
 * QR Ph / GCash / bank screenshot in R2 under tenants/<tenant>/billing/ and
 * hands it to VELTY Admin through hotel.submit_payment_proof() ->
 * core.submit_payment_proof(). VELTY Admin verifies it and extends the
 * subscription; this app never marks itself paid.
 */
export const onRequestPost: PagesHandler = async ({ request, env }) => {
  const property = await loadPropertyForRequest(request, env);
  if (!property) return error("no_property", 404);
  const staff = await staffForProperty(request, env, property.id);
  if (!staff || staff.role !== "owner") return error("Only the owner can send payment proofs.", 403);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return error("Please choose the screenshot again.", 400);
  }
  const tier = String(form.get("tier") ?? "");
  const cycle = String(form.get("cycle") ?? "");
  const amount = Number(form.get("amount"));
  const method = String(form.get("method") ?? "");
  const reference = String(form.get("reference") ?? "").trim().slice(0, 80);
  const file = form.get("file");
  if (!["A", "B", "C"].includes(tier) || !["monthly", "annual"].includes(cycle)) return error("Choose a package and billing cycle.", 400);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) return error("Enter the amount you paid.", 400);
  if (!METHODS.has(method)) return error("Choose how you paid.", 400);
  if (!file || typeof file === "string" || file.size === 0) return error("Attach the payment screenshot.", 400);
  if (file.size > MAX_BYTES) return error("The screenshot must be under 8 MB.", 400);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffImage(bytes);
  if (!kind) return error("Use a JPG, PNG, WEBP or HEIC screenshot.", 400);

  const db = serviceClient(env);
  const { data: row } = await db.from("properties").select("tenant_id").eq("id", property.id).single();
  if (!row?.tenant_id) return error("unavailable", 503);
  const { data: reserved } = await db.rpc("reserve_storage", { p_property_id: property.id, p_bytes: bytes.byteLength });
  if (reserved !== true) return error("Your package's storage is full. Delete old files or upgrade your package.", 507);

  const key = `tenants/${row.tenant_id}/billing/${crypto.randomUUID()}.${kind.ext}`;
  const release = async () => {
    await env.VELTY_BUCKET.delete(key).catch(() => undefined);
    await db.rpc("reserve_storage", { p_property_id: property.id, p_bytes: -bytes.byteLength });
  };
  try {
    await env.VELTY_BUCKET.put(key, bytes.buffer as ArrayBuffer, {
      httpMetadata: { contentType: kind.mime },
      customMetadata: { tenant_id: String(row.tenant_id), property_id: property.id, kind: "payment_proof", uploaded_by: staff.userId },
    });
  } catch {
    await release();
    return error("Upload failed. Please try again.", 502);
  }
  const { data: proofId, error: rpcError } = await db.rpc("submit_payment_proof", {
    p_property_id: property.id,
    p_user_id: staff.userId,
    p_tier: tier,
    p_billing_cycle: cycle,
    p_amount_php: Math.round(amount * 100) / 100,
    p_method: method,
    p_reference: reference || null,
    p_r2_bucket: env.R2_BUCKET_NAME ?? "velty-hotel-vault",
    p_r2_key: key,
  });
  if (rpcError) {
    await release();
    return error("Couldn't send the proof. Please try again.", 400);
  }
  return json({ id: proofId }, 201);
};
