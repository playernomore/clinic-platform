import { NextResponse } from "next/server";

import { logAudit } from "@/lib/staff/audit";
import { getStaffContext } from "@/lib/staff/context";
import { PROOF_MAX_BYTES, formatPhp, isProofMethod } from "@/lib/subscription/rules";
import { currentTime } from "@/lib/time";
import { placeAddonOrder } from "@/lib/upgrades/cart";
import { normalizeCart } from "@/lib/upgrades/cart-rules";

const TOO_LARGE = "The image is too large. The limit is 5 MB.";

function fail(message: string, status = 400) {
  return NextResponse.json({ ok: false, message }, { status });
}

/**
 * POST /api/addons/order (multipart): the clinic owner pays for a cart of add-ons with one
 * GCash or bank proof (032). Owner only, same origin.
 * Fields: cart (JSON [{ code, quantity }]), method, reference, paidOn (YYYY-MM-DD), note?, file.
 * The server prices the cart from the live price list; the browser never sends an amount.
 */
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host || new URL(origin).host !== host) return fail("Please reload the page and try again.", 403);
  if (Number(request.headers.get("content-length") ?? 0) > PROOF_MAX_BYTES + 64 * 1024) return fail(TOO_LARGE, 413);

  const ctx = await getStaffContext();
  if (!ctx) return fail("Please sign in again.", 401);
  if (ctx.role !== "owner") return fail("Only the clinic owner can buy add-ons.", 403);
  if (ctx.mode === "demo") return fail("This is the demo, so payments are switched off here.", 403);

  const form = await request.formData().catch(() => null);
  if (!form) return fail("Something went wrong. Please try again.");
  let raw: unknown = null;
  try {
    raw = JSON.parse(String(form.get("cart") ?? ""));
  } catch {
    raw = null;
  }
  const lines = normalizeCart(raw);
  if (!lines) return fail("Your cart could not be read. Please reload the page and try again.");
  const method = form.get("method");
  if (!isProofMethod(method)) return fail("Choose how you paid.");
  const reference = String(form.get("reference") ?? "").trim();
  if (reference.length < 4 || reference.length > 80) return fail("Enter the reference number from your GCash or bank receipt.");
  const paidOnRaw = String(form.get("paidOn") ?? "");
  const paidOn = /^\d{4}-\d{2}-\d{2}$/.test(paidOnRaw) ? new Date(`${paidOnRaw}T12:00:00+08:00`) : null;
  const now = currentTime();
  if (!paidOn || Number.isNaN(paidOn.getTime()) || paidOn.getTime() > now.getTime() + 86_400_000 || paidOn.getTime() < now.getTime() - 60 * 86_400_000) {
    return fail("Enter the date you paid (within the last 60 days).");
  }
  const noteRaw = String(form.get("note") ?? "").trim();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Attach a screenshot or photo of your payment.");
  if (file.size > PROOF_MAX_BYTES) return fail(TOO_LARGE, 413);

  const result = await placeAddonOrder(ctx, {
    lines,
    method,
    reference,
    paidOn,
    note: noteRaw ? noteRaw.slice(0, 300) : null,
    bytes: new Uint8Array(await file.arrayBuffer()),
  });
  if (!result.ok) return fail(result.message, result.status ?? 400);
  await logAudit(ctx, "addons.order_submitted", "clinics", ctx.clinic.id, {
    order_id: result.order.id,
    codes: lines.map((line) => line.code),
    total_php: result.totalPhp,
  }).catch(() => undefined);
  return NextResponse.json({
    ok: true,
    message: `Thank you! We received your payment of ${formatPhp(result.totalPhp)}. VELTY will check it, usually within one business day, and switch your add-ons on.`,
  });
}
