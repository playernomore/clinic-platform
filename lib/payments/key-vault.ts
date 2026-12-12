import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * AES-256-GCM for a clinic's own PayMongo secret key and webhook secret at rest (035).
 * PAYMENT_KEYS_KEY is 32 random bytes, base64 (generate with `openssl rand -base64 32`),
 * set as a Worker secret. Stored as v1.<iv>.<tag>.<ciphertext>, all base64url. The database
 * never sees a key in plain text, and no page ever shows one again after it is saved.
 */
function key(): Buffer {
  const raw = process.env.PAYMENT_KEYS_KEY;
  const bytes = raw ? Buffer.from(raw, "base64") : Buffer.alloc(0);
  if (bytes.length !== 32) throw new Error("PAYMENT_KEYS_KEY must be 32 bytes, base64-encoded.");
  return bytes;
}

export function hasPaymentKeysKey(): boolean {
  try {
    key();
    return true;
  } catch {
    return false;
  }
}

export function sealSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv, cipher.getAuthTag(), data].map((part) => (typeof part === "string" ? part : part.toString("base64url"))).join(".");
}

export function openSecret(sealed: string): string {
  const [version, iv, tag, data] = sealed.split(".");
  if (version !== "v1" || !iv || !tag || !data) throw new Error("Unknown secret format");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}
