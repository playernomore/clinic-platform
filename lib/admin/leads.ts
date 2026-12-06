import "server-only";

import { demoLeads } from "@/lib/demo/lead-store";
import { createAdminClient } from "@/lib/supabase/admin";
import type { LeadStatus, PlanTier, SalesLeadNoteRow, SalesLeadRow } from "@/types/database";

import type { PlatformAdmin } from "./auth";

/**
 * Sales leads for the platform admin panel. Supabase: service-role client,
 * only ever called after a platform-admin check (011 gives anon and
 * authenticated no table access). Demo: the in-memory lead store.
 */

export const LEAD_STATUSES: { value: LeadStatus; label: string }[] = [
  { value: "new", label: "New" },
  { value: "contacted", label: "Contacted" },
  { value: "demo_scheduled", label: "Demo scheduled" },
  { value: "demo_done", label: "Demo done" },
  { value: "won", label: "Won" },
  { value: "lost", label: "Lost" },
];

/** Badge colours per status. */
export const STATUS_TONE: Record<LeadStatus, string> = {
  new: "bg-sky-100 text-sky-800",
  contacted: "bg-slate-100 text-slate-800",
  demo_scheduled: "bg-violet-100 text-violet-800",
  demo_done: "bg-amber-100 text-amber-800",
  won: "bg-emerald-100 text-emerald-800",
  lost: "bg-rose-100 text-rose-800",
};

export function leadStatusLabel(status: LeadStatus): string {
  return LEAD_STATUSES.find((item) => item.value === status)?.label ?? status;
}

export function isLeadStatus(value: unknown): value is LeadStatus {
  return LEAD_STATUSES.some((item) => item.value === value);
}

export type LeadResult = { ok: true; message: string; id?: string } | { ok: false; message: string };

export type NewLeadInput = {
  name: string;
  clinic_name: string;
  specialty: string | null;
  city: string | null;
  mobile: string | null;
  email: string | null;
  doctors: number | null;
  branches: number | null;
  message: string | null;
  interested_tier: PlanTier | null;
};

export type LeadUpdate = {
  status: LeadStatus;
  interested_tier: PlanTier | null;
  next_follow_up_on: string | null;
  lost_reason: string | null;
};

function sortLeads(rows: SalesLeadRow[]): SalesLeadRow[] {
  return [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

// -----------------------------------------------------------------------------
// Reads
// -----------------------------------------------------------------------------

export async function listLeads(admin: PlatformAdmin): Promise<SalesLeadRow[]> {
  if (admin.mode === "demo") return sortLeads([...demoLeads().leads.values()]);
  const { data, error } = await createAdminClient()
    .from("sales_leads")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(1000);
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function getLead(
  admin: PlatformAdmin,
  id: string,
): Promise<{ lead: SalesLeadRow; notes: SalesLeadNoteRow[] } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  if (admin.mode === "demo") {
    const store = demoLeads();
    const lead = store.leads.get(id);
    if (!lead) return null;
    const notes = store.notes
      .filter((note) => note.lead_id === id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    return { lead, notes };
  }
  const db = createAdminClient();
  const [{ data: lead }, { data: notes }] = await Promise.all([
    db.from("sales_leads").select("*").eq("id", id).maybeSingle(),
    db.from("sales_lead_notes").select("*").eq("lead_id", id).order("created_at", { ascending: false }),
  ]);
  return lead ? { lead, notes: notes ?? [] } : null;
}

/** Count of leads still marked New, for the admin nav badge. */
export async function countNewLeads(admin: PlatformAdmin): Promise<number> {
  if (admin.mode === "demo") return [...demoLeads().leads.values()].filter((lead) => lead.status === "new").length;
  const { count } = await createAdminClient()
    .from("sales_leads")
    .select("id", { count: "exact", head: true })
    .eq("status", "new");
  return count ?? 0;
}

// -----------------------------------------------------------------------------
// Writes
// -----------------------------------------------------------------------------

async function addNote(
  admin: PlatformAdmin,
  leadId: string,
  kind: SalesLeadNoteRow["kind"],
  body: string,
  now: Date,
): Promise<boolean> {
  if (admin.mode === "demo") {
    demoLeads().notes.push({
      id: crypto.randomUUID(),
      lead_id: leadId,
      author_id: null,
      kind,
      body,
      created_at: now.toISOString(),
    });
    return true;
  }
  const { error } = await createAdminClient()
    .from("sales_lead_notes")
    .insert({ lead_id: leadId, author_id: admin.userId, kind, body });
  if (error) console.error("lead note failed:", error.message);
  return !error;
}

export async function createLead(admin: PlatformAdmin, input: NewLeadInput, now: Date): Promise<LeadResult> {
  if (admin.mode === "demo") {
    const id = crypto.randomUUID();
    const at = now.toISOString();
    demoLeads().leads.set(id, {
      ...input,
      id,
      created_at: at,
      updated_at: at,
      source: "manual",
      status: "new",
      lost_reason: null,
      next_follow_up_on: null,
      converted_clinic_id: null,
    });
    return { ok: true, id, message: `${input.clinic_name} added.` };
  }
  const { data, error } = await createAdminClient()
    .from("sales_leads")
    .insert({ ...input, source: "manual" })
    .select("id")
    .single();
  if (error || !data) return { ok: false, message: "The lead could not be saved. Check the mobile number." };
  return { ok: true, id: data.id, message: `${input.clinic_name} added.` };
}

export async function updateLead(admin: PlatformAdmin, id: string, update: LeadUpdate, now: Date): Promise<LeadResult> {
  const current = await getLead(admin, id);
  if (!current) return { ok: false, message: "Lead not found." };
  const next: LeadUpdate = { ...update, lost_reason: update.status === "lost" ? update.lost_reason : null };

  if (admin.mode === "demo") {
    demoLeads().leads.set(id, { ...current.lead, ...next, updated_at: now.toISOString() });
  } else {
    const { error } = await createAdminClient().from("sales_leads").update(next).eq("id", id);
    if (error) return { ok: false, message: "The lead could not be updated." };
  }

  if (current.lead.status !== next.status) {
    const reason = next.status === "lost" && next.lost_reason ? ` (${next.lost_reason})` : "";
    await addNote(
      admin,
      id,
      "status",
      `Status: ${leadStatusLabel(current.lead.status)} → ${leadStatusLabel(next.status)}${reason}`,
      now,
    );
  }
  return { ok: true, message: "Lead updated." };
}

export async function addLeadNote(admin: PlatformAdmin, id: string, body: string, now: Date): Promise<LeadResult> {
  const current = await getLead(admin, id);
  if (!current) return { ok: false, message: "Lead not found." };
  return (await addNote(admin, id, "note", body, now))
    ? { ok: true, message: "Note added." }
    : { ok: false, message: "The note could not be saved." };
}

/** After "Convert to clinic": marks the lead won and links the new clinic. */
export async function markLeadConverted(
  admin: PlatformAdmin,
  id: string,
  clinic: { id: string; name: string },
  now: Date,
): Promise<void> {
  const current = await getLead(admin, id);
  if (!current) return;
  if (admin.mode === "demo") {
    demoLeads().leads.set(id, {
      ...current.lead,
      status: "won",
      lost_reason: null,
      next_follow_up_on: null,
      converted_clinic_id: clinic.id,
      updated_at: now.toISOString(),
    });
  } else {
    const { error } = await createAdminClient()
      .from("sales_leads")
      .update({ status: "won", lost_reason: null, next_follow_up_on: null, converted_clinic_id: clinic.id })
      .eq("id", id);
    if (error) console.error("lead convert failed:", error.message);
  }
  await addNote(admin, id, "converted", `Converted to clinic: ${clinic.name}`, now);
}
