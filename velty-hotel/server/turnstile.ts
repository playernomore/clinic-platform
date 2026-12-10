/**
 * Cloudflare Turnstile check for the public booking form. Without a secret the
 * check is skipped only on dev hosts (localhost, *.pages.dev previews); a
 * production deployment missing TURNSTILE_SECRET_KEY refuses bookings rather
 * than run unprotected.
 */

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export type TurnstileResult = { ok: true } | { ok: false; status: number; message: string };

export function isDevHost(host: string): boolean {
  const h = host.toLowerCase().replace(/:\d+$/, "");
  return h === "localhost" || h === "127.0.0.1" || h.endsWith(".localhost") || h.endsWith(".pages.dev");
}

export async function verifyTurnstile(opts: {
  token: string | null;
  secret: string | undefined;
  host: string;
  remoteIp?: string | null;
  fetcher?: typeof fetch;
}): Promise<TurnstileResult> {
  if (!opts.secret) {
    return isDevHost(opts.host)
      ? { ok: true }
      : { ok: false, status: 503, message: "Online booking is not set up yet. Please message the property directly." };
  }
  if (!opts.token || opts.token.length > 2048) {
    return { ok: false, status: 400, message: "Please complete the security check and try again." };
  }
  const body = new FormData();
  body.set("secret", opts.secret);
  body.set("response", opts.token);
  if (opts.remoteIp) body.set("remoteip", opts.remoteIp);
  try {
    const res = await (opts.fetcher ?? fetch)(SITEVERIFY, { method: "POST", body });
    const data = (await res.json()) as { success?: boolean };
    return data.success === true
      ? { ok: true }
      : { ok: false, status: 400, message: "The security check expired. Please try again." };
  } catch {
    return { ok: false, status: 503, message: "Couldn't run the security check. Please try again." };
  }
}
