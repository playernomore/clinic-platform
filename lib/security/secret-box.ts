import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * AES-256-GCM for clinic secrets kept for them (035: each clinic's own PayMongo
 * secret key and webhook secret). CLINIC_SECRET_KEY is 32 random bytes,
 * base64 (`openssl rand -base64 32`), set as a Worker secret. Sealed values
 * look like v1.<iv>.<tag>.<ciphertext>, all base64url. Losing the key means
 * every clinic reconnects PayMongo; nothing else is lost.
 */
function key(): Buffer {
  const raw = process.env.CLINIC_SECRET_KEY;
  const bytes = raw ? Buffer.from(raw, "base64") : Buffer.alloc(0);
  if (bytes.length !== 32) throw new Error("CLINIC_SECRET_KEY must be 32 bytes, base64-encoded.");
  return bytes;
}

export function hasSecretKey(): boolean {
  try {
    key();
    return true;
  } catch {
    return false;
  }
}

export function seal(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

export function unseal(sealed: string): string {
  const [version, iv, tag, data] = sealed.split(".");
  if (version !== "v1" || !iv || !tag || !data) throw new Error("Unknown sealed format");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}
