/**
 * Reports to VELTY Admin's public core API (api.veltysolutions.com, Worker velty-core-api).
 *
 *   POST /v1/trials  a new free trial (signed: needs VELTY_INTAKE_SECRET)
 *   POST /v1/leads   a "Book a demo" request (unsigned; the API accepts server-to-server posts)
 *
 * Signed requests carry
 *   X-Velty-App:       care
 *   X-Velty-Timestamp: Unix seconds
 *   X-Velty-Signature: hex HMAC-SHA256(secret, "care.<timestamp>.<hex SHA-256 of the body>")
 * VELTY_INTAKE_SECRET is a Worker secret (never a build variable). It must equal
 * INTAKE_SECRET_CARE on velty-core-api. Without it, trials are simply not reported.
 *
 * This is a copy of Care's own records, never a replacement: every call here is best effort,
 * has a short timeout and never throws, so a sign-up or demo request never fails because of it.
 * Not the same format as lib/platform/signature.ts (that one is for the old control panel).
 */

import type { PlanTier } from "@/types/database";

export const DEFAULT_CORE_API_URL = "https://api.veltysolutions.com";
const APP = "care";
const TIMEOUT_MS = 4000;

const encoder = new TextEncoder();

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(body: Uint8Array): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", body as BufferSource));
}

/** Signs a request body (text, or the exact bytes of a multipart upload). */
export async function signIntake(secret: string, app: string, timestamp: number, body: string | Uint8Array) {
  const bytes = typeof body === "string" ? encoder.encode(body) : body;
  const ts = String(Math.floor(timestamp));
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(`${app}.${ts}.${await sha256Hex(bytes)}`));
  return { "X-Velty-App": app, "X-Velty-Timestamp": ts, "X-Velty-Signature": toHex(signature) };
}

export function coreApiUrl(): string {
  const configured = process.env.VELTY_CORE_API_URL?.trim();
  return (configured || DEFAULT_CORE_API_URL).replace(/\/+$/, "");
}

/** Care tiers A/B/C are VELTY Admin's starter/growth/scale. */
export function planCodeForTier(tier: PlanTier | "unsure" | null | undefined): "starter" | "growth" | "scale" | null {
  if (tier === "A") return "starter";
  if (tier === "B") return "growth";
  if (tier === "C") return "scale";
  return null;
}

type Sent = { sent: true; status: number } | { sent: false; reason: string };

async function post(path: string, payload: unknown, signed: boolean, fetcher: typeof fetch): Promise<Sent> {
  const body = JSON.stringify(payload);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (signed) {
    const secret = process.env.VELTY_INTAKE_SECRET?.trim();
    if (!secret) return { sent: false, reason: "not configured" };
    Object.assign(headers, await signIntake(secret, APP, Date.now() / 1000, body));
  }
  try {
    const response = await fetcher(`${coreApiUrl()}${path}`, {
      method: "POST",
      headers,
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) console.error(`velty core ${path} failed:`, response.status);
    return { sent: true, status: response.status };
  } catch (error) {
    console.error(`velty core ${path} failed:`, error instanceof Error ? error.name : "unknown");
    return { sent: false, reason: "network" };
  }
}

/** True when VELTY_INTAKE_SECRET is set, so signed calls to VELTY Admin can be made. */
export function intakeConfigured(): boolean {
  return (process.env.VELTY_INTAKE_SECRET?.trim().length ?? 0) >= 32;
}

export type CoreAnswer<T> = { ok: true; status: number; data: T } | { ok: false; status: number; message: string | null };

/** A signed JSON call to VELTY Admin that returns its answer. Never throws. */
export async function callCore<T>(path: string, payload: unknown, fetcher: typeof fetch = fetch, timeoutMs = 15_000): Promise<CoreAnswer<T>> {
  const secret = process.env.VELTY_INTAKE_SECRET?.trim();
  if (!secret) return { ok: false, status: 0, message: null };
  try {
    const body = JSON.stringify(payload);
    const headers = { "Content-Type": "application/json", ...(await signIntake(secret, APP, Date.now() / 1000, body)) };
    const response = await fetcher(`${coreApiUrl()}${path}`, { method: "POST", headers, body, signal: AbortSignal.timeout(timeoutMs) });
    const json = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
    if (!response.ok || !json) {
      if (response.status === 401) console.error(`velty core ${path}: signature refused (VELTY_INTAKE_SECRET differs)`);
      return { ok: false, status: response.status, message: typeof json?.error === "string" ? json.error : null };
    }
    return { ok: true, status: response.status, data: json };
  } catch (error) {
    console.error(`velty core ${path} failed:`, error instanceof Error ? error.name : "unknown");
    return { ok: false, status: 0, message: null };
  }
}

export type TrialReport = {
  clinicId: string;
  clinicName: string;
  ownerName: string;
  ownerEmail: string;
  ownerMobile: string;
  tier: PlanTier;
  trialEndsAt: string; // ISO timestamp
};

/** Tells VELTY Admin about a new free trial. Never throws. */
export async function reportTrial(trial: TrialReport, fetcher: typeof fetch = fetch): Promise<Sent> {
  try {
    return await post(
      "/v1/trials",
      {
        tenant_id: trial.clinicId,
        business_name: trial.clinicName,
        owner_name: trial.ownerName,
        owner_email: trial.ownerEmail,
        owner_phone: trial.ownerMobile || null,
        plan_code: planCodeForTier(trial.tier),
        trial_ends_at: trial.trialEndsAt.slice(0, 10),
      },
      true,
      fetcher,
    );
  } catch {
    return { sent: false, reason: "error" };
  }
}

export type LeadReport = {
  name: string;
  clinic: string;
  specialty: string;
  city: string;
  mobile: string;
  email: string;
  pkg: PlanTier | "unsure";
  doctors: string;
  branches: string;
  message: string;
};

function wholeOrNull(value: string): number | null {
  const n = Number(value);
  return value && Number.isInteger(n) && n >= 0 ? n : null;
}

/** Copies a "Book a demo" request to VELTY Admin's Leads. Never throws. */
export async function reportLead(lead: LeadReport, fetcher: typeof fetch = fetch): Promise<Sent> {
  try {
    return await post(
      "/v1/leads",
      {
        app: APP,
        name: lead.name,
        business_name: lead.clinic,
        business_type: lead.specialty || null,
        city: lead.city || null,
        mobile: lead.mobile,
        email: lead.email || null,
        team_size: wholeOrNull(lead.doctors),
        branches: wholeOrNull(lead.branches),
        message: lead.message || null,
        plan_code: planCodeForTier(lead.pkg),
      },
      false,
      fetcher,
    );
  } catch {
    return { sent: false, reason: "error" };
  }
}
