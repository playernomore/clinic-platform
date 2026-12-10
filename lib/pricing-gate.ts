import type { NextRequest, NextResponse } from "next/server";

/**
 * Demo first, then pricing (Jefferson, 2026-12-11). On the live app, /pricing
 * is only for people who have tried a demo: veltysolutions.com sets the
 * velty_demo cookie on .veltysolutions.com when a visitor opens a demo or asks
 * for one by email. Signed-in customers (e.g. trial accounts paying) and links
 * sent by sales (?from=demo) always get through. Demo deployments are not gated.
 * A soft gate: prices are not secret.
 */
export const PRICING_GATE_URL = "https://veltysolutions.com/demo/";

export function canSeePricing(request: NextRequest): boolean {
  if (request.cookies.get("velty_demo")?.value === "1") return true;
  if (request.nextUrl.searchParams.get("from") === "demo") return true;
  return request.cookies.getAll().some((c) => c.name.startsWith("sb-") && c.name.includes("auth-token"));
}

/** Demo deployments mark the visitor as having seen a demo, so veltysolutions.com/pricing opens for them. */
export function markSawDemo(response: NextResponse, host: string): void {
  if (!host.replace(/:\d+$/, "").endsWith("veltysolutions.com")) return;
  response.cookies.set("velty_demo", "1", {
    domain: "veltysolutions.com",
    path: "/",
    maxAge: 60 * 60 * 24 * 90,
    secure: true,
    sameSite: "lax",
  });
}
