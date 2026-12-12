import type { PagesHandler } from "../../server/env";
import { json } from "../../server/http";

/**
 * GET /api/config: the public Supabase settings, for screens that don't
 * belong to one property yet (sign-in, the property picker).
 */
export const onRequestGet: PagesHandler = ({ env }) =>
  json({ supabase: { url: env.SUPABASE_URL, anonKey: env.SUPABASE_ANON_KEY }, turnstileSiteKey: env.TURNSTILE_SITE_KEY ?? null });
