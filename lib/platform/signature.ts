/**
 * Signed requests from the VELTY control center (controlpanel.veltysolutions.com,
 * served by VELTY Care) to a product's private platform API (/api/platform/v1).
 *
 * Both sides hold the same secret, VELTY_PLATFORM_SECRET (a Worker secret, never
 * a build variable). The caller signs
 *
 *   <unix seconds>\n<METHOD>\n<path + query>\n<sha256 hex of the body>
 *
 * with HMAC-SHA256 and sends it in x-velty-signature, the time in
 * x-velty-timestamp and the signed-in VELTY staff email in x-velty-actor (for
 * the audit log). Requests older or newer than 5 minutes are refused.
 *
 * The same file lives in clinic-platform and velty-studio: keep them identical.
 */

export const SIGNATURE_HEADER = "x-velty-signature";
export const TIMESTAMP_HEADER = "x-velty-timestamp";
export const ACTOR_HEADER = "x-velty-actor";
export const MAX_SKEW_SECONDS = 300;

const encoder = new TextEncoder();

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", encoder.encode(text)));
}

export async function signPlatformRequest(input: {
  secret: string;
  method: string;
  path: string;
  body: string;
  timestamp: number;
}): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(input.secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const message = `${input.timestamp}\n${input.method.toUpperCase()}\n${input.path}\n${await sha256Hex(input.body)}`;
  return toHex(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
}

/** Constant-time comparison of two hex strings. */
function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifyPlatformSignature(input: {
  secret: string;
  method: string;
  path: string;
  body: string;
  timestamp: string | null;
  signature: string | null;
  nowSeconds: number;
}): Promise<boolean> {
  if (!input.secret || !input.timestamp || !input.signature) return false;
  if (!/^\d{1,12}$/.test(input.timestamp) || !/^[0-9a-f]{64}$/.test(input.signature)) return false;
  const timestamp = Number(input.timestamp);
  if (Math.abs(input.nowSeconds - timestamp) > MAX_SKEW_SECONDS) return false;
  const expected = await signPlatformRequest({
    secret: input.secret,
    method: input.method,
    path: input.path,
    body: input.body,
    timestamp,
  });
  return sameHex(expected, input.signature);
}
