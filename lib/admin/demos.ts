import "server-only";

import type { PlatformAdmin } from "@/lib/admin/auth";
import { PRODUCTS, type ProductKey } from "@/lib/admin/products";

/**
 * Public demos and how to reset them. Demo data lives in memory inside the
 * demo Worker, so a reset is a fresh deploy of that Worker: every copy starts
 * again from the seeded sample data. The deploy is started with a Workers
 * Builds deploy hook whose URL is kept as a secret on this Worker (the URL is
 * the credential, so it is never shown on the page).
 */

export type DemoSite = {
  key: string;
  product: ProductKey;
  name: string;
  url: string;
  /** Cloudflare Worker that serves the demo. */
  worker: string | null;
  /** Secret holding the Workers Builds deploy hook URL. */
  hookEnv: string | null;
};

const ALL_DEMO_SITES: DemoSite[] = [
  {
    key: "care",
    product: "care",
    name: "VELTYCare demo",
    url: "https://demo.clinic.veltysolutions.com/",
    worker: "veltycare",
    hookEnv: "DEMO_RESET_HOOK_CARE",
  },
  {
    key: "studio",
    product: "studio",
    name: "VELTYStudio demo",
    url: "https://demo.studio.veltysolutions.com/",
    worker: "velty-studio-demo",
    hookEnv: "DEMO_RESET_HOOK_STUDIO",
  },
  {
    key: "inventory",
    product: "inventory",
    name: "VELTY Inventory demo",
    url: "https://demo.inventory.veltysolutions.com/",
    worker: null,
    hookEnv: null,
  },
];

/** Demos of products that are not disabled (VELTY Inventory's is hidden while it is off). */
export const DEMO_SITES: DemoSite[] = ALL_DEMO_SITES.filter((demo) => !PRODUCTS[demo.product].disabled);

const HOOK_PREFIX = "https://api.cloudflare.com/client/v4/workers/builds/deploy_hooks/";

export type DemoState = "ready" | "no_hook" | "no_demo";

export function demoState(demo: DemoSite): DemoState {
  if (!demo.worker || !demo.hookEnv) return "no_demo";
  const hook = process.env[demo.hookEnv];
  return hook && hook.startsWith(HOOK_PREFIX) ? "ready" : "no_hook";
}

export type ResetResult = { ok: boolean; message: string };

/** Starts a fresh deploy of one demo Worker. Never throws. */
export async function resetDemo(admin: PlatformAdmin, key: string): Promise<ResetResult> {
  const demo = DEMO_SITES.find((site) => site.key === key);
  if (!demo) return { ok: false, message: "Unknown demo." };
  if (admin.mode === "demo") {
    return { ok: true, message: `${demo.name}: this is the demo Control Panel, so nothing was reset.` };
  }
  const state = demoState(demo);
  if (state === "no_demo") return { ok: false, message: `${demo.name} is not deployed yet.` };
  if (state === "no_hook") {
    return { ok: false, message: `${demo.name}: set the ${demo.hookEnv} secret on this Worker first.` };
  }
  try {
    const res = await fetch(process.env[demo.hookEnv!]!, {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    console.info(`[demo-reset] ${demo.key} by ${admin.email ?? admin.userId}: HTTP ${res.status}`);
    if (res.status === 429) return { ok: false, message: "Too many resets in a minute. Wait a minute and try again." };
    if (!res.ok) return { ok: false, message: `Cloudflare refused the reset (HTTP ${res.status}). Check the deploy hook.` };
    return {
      ok: true,
      message: `${demo.name} is resetting. It rebuilds in about 2 to 3 minutes, then shows fresh sample data.`,
    };
  } catch {
    return { ok: false, message: "Could not reach Cloudflare. Try again." };
  }
}
