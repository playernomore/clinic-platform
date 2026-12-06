import "server-only";

/**
 * Cloudflare Turnstile. Enabled only when both keys are set; otherwise the
 * booking form relies on the honeypot and throttle (demo mode, local dev).
 * https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
 */

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
export const TURNSTILE_ACTION = "booking";

export function turnstileSiteKey(): string | null {
  return process.env.TURNSTILE_SECRET_KEY ? (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || null) : null;
}

export type TurnstileResult = { ok: true } | { ok: false; reason: "missing_token" | "invalid_token" | "unavailable" };

export async function verifyTurnstile(
  token: string,
  ip: string | null,
  expectedAction: string = TURNSTILE_ACTION,
): Promise<TurnstileResult> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret || !turnstileSiteKey()) return { ok: true };
  if (!token || token.length > 2048) return { ok: false, reason: "missing_token" };

  const body = new URLSearchParams({ secret, response: token });
  if (ip) body.set("remoteip", ip);
  try {
    const response = await fetch(VERIFY_URL, { method: "POST", body, signal: AbortSignal.timeout(8000) });
    const data = (await response.json()) as { success?: boolean; action?: string; "error-codes"?: string[] };
    if (data.success && (!data.action || data.action === expectedAction)) return { ok: true };
    console.warn("turnstile rejected:", (data["error-codes"] ?? []).join(",") || "no reason");
    return { ok: false, reason: "invalid_token" };
  } catch {
    console.error("turnstile siteverify unreachable");
    return { ok: false, reason: "unavailable" };
  }
}
