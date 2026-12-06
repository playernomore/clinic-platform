import "server-only";

import { headers } from "next/headers";

/**
 * Best-effort client IP for throttling and Turnstile. On Vercel the first
 * x-forwarded-for entry is set by the platform; elsewhere it is only a hint.
 */
export async function clientIp(): Promise<string | null> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || h.get("x-real-ip")?.trim() || h.get("cf-connecting-ip")?.trim();
  return ip && ip.length <= 64 ? ip : null;
}
