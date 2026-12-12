import { NextResponse } from "next/server";

import { logAudit } from "@/lib/staff/audit";
import { getStaffContext } from "@/lib/staff/context";
import { startAddonCardCheckout } from "@/lib/upgrades/card-checkout";
import { normalizeCart } from "@/lib/upgrades/cart-rules";

function fail(message: string, status = 400) {
  return NextResponse.json({ ok: false, message }, { status });
}

/**
 * POST /api/addons/checkout (JSON { cart: [{ code, quantity }] }): starts a PayMongo card
 * checkout for the owner's cart of add-ons (034) and returns its URL. Owner only, same origin.
 * The server prices the cart from the live price list; the browser never sends an amount.
 */
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host || new URL(origin).host !== host) return fail("Please reload the page and try again.", 403);
  if (Number(request.headers.get("content-length") ?? 0) > 16 * 1024) return fail("Your cart is too large.", 413);

  const ctx = await getStaffContext();
  if (!ctx) return fail("Please sign in again.", 401);
  if (ctx.role !== "owner") return fail("Only the clinic owner can buy add-ons.", 403);

  const body = (await request.json().catch(() => null)) as { cart?: unknown } | null;
  const lines = normalizeCart(body?.cart ?? null);
  if (!lines) return fail("Your cart could not be read. Please reload the page and try again.");

  const result = await startAddonCardCheckout(ctx, lines);
  if (!result.ok) return fail(result.message, result.status ?? 400);
  await logAudit(ctx, "addons.card_checkout_started", "clinics", ctx.clinic.id, { codes: lines.map((l) => l.code) }).catch(() => undefined);
  return NextResponse.json({ ok: true, url: result.url });
}
