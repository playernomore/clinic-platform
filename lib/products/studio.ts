import "server-only";

import type { PlatformAdmin } from "@/lib/admin/auth";
import { ACTOR_HEADER, SIGNATURE_HEADER, TIMESTAMP_HEADER, signPlatformRequest } from "@/lib/platform/signature";

/**
 * VELTYStudio in the VELTY control center. VELTYStudio has its own Supabase
 * project; the control center never holds its keys. It calls VELTYStudio's
 * private platform API (velty-studio/app/api/platform/v1) with a signed
 * request (lib/platform/signature.ts), and VELTYStudio runs its own admin
 * functions and writes its own audit rows naming the VELTY staff member.
 *
 * Needs, on the veltycare-production Worker:
 *   VELTY_PLATFORM_SECRET  (secret, same value on velty-studio's Worker, 32+ characters)
 *   VELTYSTUDIO_PLATFORM_URL (optional, default https://veltystudio.veltysolutions.com)
 */

export type StudioTier = "A" | "B" | "C";

/** Mirrors velty-studio/lib/plans.ts (names and launch prices). */
/** Keep in step with velty-studio/lib/plans.ts and veltysolutions.com/pricing. 999 = unlimited. */
export const STUDIO_PLANS: Record<
  StudioTier,
  { name: string; launchPricePhp: number; annualPricePhp: number; maxPhotographers: number; maxStaff: number; storageGb: number }
> = {
  A: { name: "Starter", launchPricePhp: 590, annualPricePhp: 500, maxPhotographers: 1, maxStaff: 1, storageGb: 25 },
  B: { name: "Growth", launchPricePhp: 1290, annualPricePhp: 1095, maxPhotographers: 2, maxStaff: 2, storageGb: 150 },
  C: { name: "Scale", launchPricePhp: 2490, annualPricePhp: 2115, maxPhotographers: 999, maxStaff: 999, storageGb: 500 },
};

/** Keep in step with velty-studio/lib/platform/api.ts (PlatformStudio). */
export type ControlStudio = {
  id: string;
  slug: string;
  name: string;
  custom_domain: string | null;
  plan_tier: StudioTier;
  status: "active" | "suspended";
  signup_source: "admin" | "self";
  trial_ends_at: string | null;
  max_photographers: number;
  max_staff: number;
  seats: { owners: number; photographers: number; staff: number };
  storage_quota_bytes: number;
  storage_used_bytes: number;
  sms_addon_enabled: boolean;
  reports_addon_enabled: boolean;
  billing_addon_enabled: boolean;
  /** 020 on VELTYStudio; absent from older deployments. */
  paid_until?: string | null;
  billing_cycle?: "monthly" | "annual" | null;
  created_at: string;
};

/** velty-studio 020: price now and subscription payments (null when Studio has no database). */
export type ControlStudioSubscription = {
  online: boolean;
  monthly_php: number;
  annual_php: number;
  payments: {
    id: string;
    provider: "paymongo" | "manual";
    status: "pending" | "paid" | "failed" | "cancelled";
    cycle: "monthly" | "annual";
    amount_php: number;
    method: string | null;
    reference: string | null;
    receipt_number: string | null;
    paid_at: string | null;
    period_end: string | null;
    failure_reason: string | null;
    recorded_by: string | null;
    receipt_emailed_at: string | null;
    created_at: string;
  }[];
};

export type ControlStudioMember = {
  email: string;
  role: "owner" | "photographer" | "assistant";
  is_active: boolean;
  invite_pending: boolean;
};

export type StudioAction =
  | { action: "extend_trial"; days: number }
  | { action: "mark_paid" }
  | { action: "suspend" }
  | { action: "reactivate" }
  | {
      action: "record_payment";
      cycle: "monthly" | "annual";
      amount_php: number;
      method: string;
      reference: string | null;
      note: string | null;
      paid_on: string | null;
      email_receipt: boolean;
    }
  | { action: "email_receipt"; payment_id: string };

export type StudioResult<T> = { ok: true; data: T } | { ok: false; message: string };

const DEFAULT_URL = "https://veltystudio.veltysolutions.com";

function config(): { base: string; secret: string } | null {
  const secret = process.env.VELTY_PLATFORM_SECRET ?? "";
  if (secret.length < 32) return null;
  const base = (process.env.VELTYSTUDIO_PLATFORM_URL || DEFAULT_URL).replace(/\/+$/, "");
  return { base, secret };
}

/** False until VELTY_PLATFORM_SECRET is set on this Worker (local dev and demos: always false). */
export function isStudioConnected(): boolean {
  return config() !== null;
}

async function call<T>(
  admin: PlatformAdmin,
  method: "GET" | "POST",
  path: string,
  payload?: unknown,
): Promise<StudioResult<T>> {
  const cfg = config();
  if (!cfg) return { ok: false, message: "VELTYStudio is not connected yet (VELTY_PLATFORM_SECRET is not set)." };
  if (admin.mode !== "supabase" || !admin.email) {
    return { ok: false, message: "Sign in with your VELTY staff account to manage VELTYStudio." };
  }
  const body = payload === undefined ? "" : JSON.stringify(payload);
  const timestamp = Math.floor(Date.now() / 1000);
  const fullPath = `/api/platform/v1${path}`;
  const signature = await signPlatformRequest({ secret: cfg.secret, method, path: fullPath, body, timestamp });
  let res: Response;
  try {
    res = await fetch(`${cfg.base}${fullPath}`, {
      method,
      headers: {
        [TIMESTAMP_HEADER]: String(timestamp),
        [SIGNATURE_HEADER]: signature,
        [ACTOR_HEADER]: admin.email,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body || undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return { ok: false, message: "VELTYStudio did not answer. Try again in a minute." };
  }
  const json = (await res.json().catch(() => null)) as (T & { message?: string }) | null;
  if (res.status === 404 && path === "/studios") {
    return { ok: false, message: "VELTYStudio's platform API is off: set the same VELTY_PLATFORM_SECRET on its Worker." };
  }
  if (res.status === 401) return { ok: false, message: "VELTYStudio refused the request: the two VELTY_PLATFORM_SECRET values differ." };
  if (!res.ok || !json) return { ok: false, message: json?.message ?? `VELTYStudio answered with an error (${res.status}).` };
  return { ok: true, data: json };
}

export async function listControlStudios(admin: PlatformAdmin): Promise<StudioResult<ControlStudio[]>> {
  const result = await call<{ studios: ControlStudio[] }>(admin, "GET", "/studios");
  return result.ok ? { ok: true, data: result.data.studios } : result;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getControlStudio(
  admin: PlatformAdmin,
  studioId: string,
): Promise<StudioResult<{ studio: ControlStudio; members: ControlStudioMember[]; subscription?: ControlStudioSubscription | null }> | null> {
  if (!UUID.test(studioId)) return null;
  return call(admin, "GET", `/studios/${studioId}`);
}

export async function runStudioAction(
  admin: PlatformAdmin,
  studioId: string,
  action: StudioAction,
): Promise<{ ok: boolean; message: string }> {
  if (!UUID.test(studioId)) return { ok: false, message: "Studio not found." };
  const result = await call<{ ok: boolean; message: string }>(admin, "POST", `/studios/${studioId}/actions`, action);
  return result.ok ? result.data : { ok: false, message: result.message };
}

/** Trial days left (ceil), or null when the studio is not on a trial. */
export function studioTrialDaysLeft(studio: Pick<ControlStudio, "trial_ends_at">, now: Date): number | null {
  if (!studio.trial_ends_at) return null;
  return Math.ceil((Date.parse(studio.trial_ends_at) - now.getTime()) / 86_400_000);
}

/** velty-studio GET /api/platform/v1/analytics: paid subscription payments and suspensions, all studios. */
export type ControlStudioAnalytics = {
  payments: {
    studio_id: string;
    provider: "paymongo" | "manual";
    cycle: "monthly" | "annual";
    amount_php: number;
    paid_at: string;
    period_end: string | null;
  }[];
  suspensions: { studio_id: string; action: string; at: string }[];
};

export async function getStudioAnalytics(admin: PlatformAdmin): Promise<StudioResult<ControlStudioAnalytics>> {
  return call<ControlStudioAnalytics>(admin, "GET", "/analytics");
}
