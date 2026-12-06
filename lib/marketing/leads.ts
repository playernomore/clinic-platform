import "server-only";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";

import { demoLeads } from "@/lib/demo/lead-store";
import { getSupabasePublicEnv } from "@/lib/supabase/env";
import type { Database } from "@/types/database";

import type { DemoRequest } from "./demo-request";

export type SaveLeadResult = { ok: true; stored: "database" | "demo" } | { ok: false; reason: "too_many" | "failed" };

function toInt(value: string): number | null {
  return value ? Number(value) : null;
}

/**
 * Saves a "Book a demo" request as a sales lead. Supabase: the anon
 * submit_sales_lead() RPC (011), never the service role. Demo mode: the
 * in-memory lead store, so it shows up in /admin/leads.
 */
export async function saveLead(request: DemoRequest): Promise<SaveLeadResult> {
  const env = getSupabasePublicEnv();
  if (!env) {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    demoLeads().leads.set(id, {
      id,
      created_at: now,
      updated_at: now,
      name: request.name,
      clinic_name: request.clinic,
      specialty: request.specialty || null,
      city: request.city || null,
      mobile: request.mobile.replace(/^\+?63/, "0"),
      email: request.email || null,
      doctors: toInt(request.doctors),
      branches: toInt(request.branches),
      message: request.message || null,
      interested_tier: request.pkg === "unsure" ? null : request.pkg,
      source: "website",
      status: "new",
      lost_reason: null,
      next_follow_up_on: null,
      converted_clinic_id: null,
    });
    return { ok: true, stored: "demo" };
  }

  const supabase = createSupabaseClient<Database>(env.url, env.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await supabase.rpc("submit_sales_lead", {
    p_name: request.name,
    p_clinic_name: request.clinic,
    p_specialty: request.specialty || null,
    p_city: request.city || null,
    p_mobile: request.mobile,
    p_email: request.email || null,
    p_doctors: toInt(request.doctors),
    p_branches: toInt(request.branches),
    p_message: request.message || null,
  });
  if (error) {
    if (error.message.includes("too_many")) return { ok: false, reason: "too_many" };
    console.error("submit_sales_lead failed:", error.code);
    return { ok: false, reason: "failed" };
  }
  return { ok: true, stored: "database" };
}
