import "server-only";

import { headers } from "next/headers";

/**
 * Best-effort client IP for throttling and Turnstile. On Cloudflare,
 * cf-connecting-ip is set by the edge and cannot be spoofed by the visitor;
 * x-forwarded-for / x-real-ip are only hints (local dev and other hosts).
 */
export async function clientIp(): Promise<string | null> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = h.get("cf-connecting-ip")?.trim() || forwarded || h.get("x-real-ip")?.trim();
  return ip && ip.length <= 64 ? ip : null;
}
