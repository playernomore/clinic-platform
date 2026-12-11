import "server-only";

import type { Json } from "@/types/database";
import { demoAuditEntries, demoLogAudit } from "@/lib/demo/staff-store";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { StaffContext } from "./context";

/**
 * RA 10173 audit trail for things the app does outside the SQL functions
 * (opening a chart or file, exporting, Drive). Writes go through the
 * log_audit_event() RPC, which fixes the actor to the signed-in user.
 * Logging never blocks the action it describes: failures are reported to the
 * server log only.
 */
export type AuditTarget =
  | "patients"
  | "appointments"
  | "medical_records"
  | "clinics"
  | "audit_logs"
  | "clinic_members"
  | "dispensary_sales"
  | "chat_messages";

export async function logAudit(
  ctx: StaffContext,
  action: string,
  table: AuditTarget,
  targetId: string | null,
  details: Record<string, Json> = {},
  now: Date = new Date(),
): Promise<void> {
  if (ctx.mode === "demo") {
    demoLogAudit(ctx.clinic.id, action, table, targetId, details, now);
    return;
  }
  const supabase = await createClient();
  if (!supabase) return;
  const { error } = await supabase.rpc("log_audit_event", {
    p_clinic_id: ctx.clinic.id,
    p_action: action,
    p_target_table: table,
    p_target_id: targetId,
    p_details: details,
  });
  if (error) console.error("audit log failed:", action, error.message);
}

export type AuditEntry = {
  id: string;
  at: string;
  action: string;
  table: string;
  targetId: string | null;
  details: Record<string, unknown>;
  actor: string;
};

export type AuditQuery = {
  /** Manila dates, YYYY-MM-DD, inclusive. */
  from: string;
  to: string;
  prefix: string | null;
  page: number;
  pageSize: number;
  /** Add-on search: only entries about these patients (target or details.patient_id). */
  patientIds?: string[] | null;
};

/** Manila calendar day [from, to] to UTC instants. */
function range(query: AuditQuery): { start: string; end: string } {
  const start = new Date(`${query.from}T00:00:00+08:00`);
  const end = new Date(`${query.to}T00:00:00+08:00`);
  end.setUTCDate(end.getUTCDate() + 1);
  return { start: start.toISOString(), end: end.toISOString() };
}

export async function listAudit(
  ctx: StaffContext,
  query: AuditQuery,
  now: Date,
): Promise<{ entries: AuditEntry[]; hasMore: boolean }> {
  const { start, end } = range(query);
  const offset = (query.page - 1) * query.pageSize;

  if (ctx.mode === "demo") {
    const all = demoAuditEntries(ctx.clinic.id, now).filter(
      (entry) =>
        entry.at >= start &&
        entry.at < end &&
        (!query.prefix || entry.action.startsWith(query.prefix)) &&
        (!query.patientIds ||
          query.patientIds.includes(entry.target ?? "") ||
          query.patientIds.includes(String(entry.details.patient_id ?? ""))),
    );
    const page = all.slice(offset, offset + query.pageSize);
    return {
      entries: page.map((entry) => ({
        id: entry.id,
        at: entry.at,
        action: entry.action,
        table: entry.table,
        targetId: entry.target,
        details: entry.details,
        actor: entry.action.startsWith("public_booking.") ? "Patient (online)" : "Sales demo (owner)",
      })),
      hasMore: all.length > offset + query.pageSize,
    };
  }

  const supabase = await createClient();
  if (!supabase) return { entries: [], hasMore: false };
  let request = supabase
    .from("audit_logs")
    .select("id, created_at, action, target_table, target_id, details, actor_id")
    .eq("clinic_id", ctx.clinic.id)
    .gte("created_at", start)
    .lt("created_at", end);
  if (query.prefix) request = request.like("action", `${query.prefix}%`);
  if (query.patientIds) {
    // Ids come from our own patient search (UUIDs), never raw user text.
    const ids = query.patientIds.filter((id) => /^[0-9a-f-]{36}$/i.test(id));
    if (!ids.length) return { entries: [], hasMore: false };
    request = request.or(`target_id.in.(${ids.join(",")}),details->>patient_id.in.(${ids.join(",")})`);
  }
  const { data, error } = await request
    .order("created_at", { ascending: false })
    .range(offset, offset + query.pageSize); // one extra row tells us there is a next page
  if (error) throw new Error(error.message);

  const rows = data.slice(0, query.pageSize);
  const actors = await actorNames(ctx, [...new Set(rows.map((row) => row.actor_id).filter((id): id is string => !!id))]);
  return {
    entries: rows.map((row) => ({
      id: row.id,
      at: row.created_at,
      action: row.action,
      table: row.target_table,
      targetId: row.target_id,
      details: (row.details as Record<string, unknown>) ?? {},
      actor: row.actor_id
        ? (actors.get(row.actor_id) ?? "Former staff")
        : row.action.startsWith("public_booking.")
          ? "Patient (online)"
          : "System",
    })),
    hasMore: data.length > query.pageSize,
  };
}

/**
 * "Email (role)" for each actor. Roles come from clinic_members (RLS);
 * emails need the service role and are skipped when it is not configured.
 */
async function actorNames(ctx: StaffContext, userIds: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (!userIds.length) return names;
  const supabase = await createClient();
  const { data: members } = supabase
    ? await supabase.from("clinic_members").select("user_id, role").eq("clinic_id", ctx.clinic.id).in("user_id", userIds)
    : { data: [] };
  const roles = new Map((members ?? []).map((member) => [member.user_id, member.role]));

  let admin: ReturnType<typeof createAdminClient> | null = null;
  try {
    admin = process.env.SUPABASE_SERVICE_ROLE_KEY ? createAdminClient() : null;
  } catch {
    admin = null;
  }
  await Promise.all(
    userIds.map(async (id) => {
      let label = id === ctx.userId ? "You" : `Staff ${id.slice(0, 8)}`;
      if (admin) {
        const { data } = await admin.auth.admin.getUserById(id);
        if (data.user?.email) label = id === ctx.userId ? `You (${data.user.email})` : data.user.email;
      }
      const role = roles.get(id);
      names.set(id, role ? `${label} · ${role}` : label);
    }),
  );
  return names;
}
