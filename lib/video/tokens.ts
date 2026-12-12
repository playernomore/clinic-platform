import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { JOIN_TOKEN_PATTERN } from "./rules";

/** A patient's room link token (32 random bytes) and the hash we store. */
export function newJoinToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashJoinToken(token) };
}

export function hashJoinToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function isJoinToken(value: unknown): value is string {
  return typeof value === "string" && JOIN_TOKEN_PATTERN.test(value);
}
