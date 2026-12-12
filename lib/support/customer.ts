import "server-only";

import { callCore, intakeConfigured } from "@/lib/velty-core/intake";
import type { SupportCategory, SupportMessageRow, SupportStatus, SupportTicketRow } from "@/types/database";

import { SUPPORT_ADDRESS } from "./email";
import * as local from "./store";
import type { SupportMode, SupportRequester, SupportResult, SupportTenant, SupportThread } from "./store";

/**
 * The clinic's own Support pages (/app/support). Tickets live in VELTY Admin
 * (api.veltysolutions.com/v1/support, signed as app "care" with VELTY_INTAKE_SECRET),
 * where the VELTY team answers them and the emails are sent.
 *
 * Without the secret (and in demo mode) the old local store is used, as before.
 * The old control panel routes for Studio and Business (/api/platform/v1/support,
 * /api/erp/support) still use the local store until those apps call VELTY Admin themselves.
 */

type RemoteTicket = {
  id: string;
  number: number;
  subject: string;
  category: SupportCategory;
  status: SupportStatus;
  requester_name: string | null;
  requester_email: string;
  created_at: string;
  last_message_at: string;
  closed_at: string | null;
};
type RemoteMessage = { id: string; author: "customer" | "staff"; author_name: string | null; body: string; created_at: string };

const remote = (mode: SupportMode) => mode === "supabase" && intakeConfigured();
const UNAVAILABLE = `Support is not available right now. Please email ${SUPPORT_ADDRESS}.`;

function toRow(tenant: SupportTenant, t: RemoteTicket): SupportTicketRow {
  return {
    id: t.id,
    number: t.number,
    product: "care",
    tenant_id: tenant.id,
    tenant_name: tenant.name,
    requester_user_id: null,
    requester_name: t.requester_name,
    requester_email: t.requester_email,
    requester_role: null,
    subject: t.subject,
    category: t.category,
    status: t.status,
    created_at: t.created_at,
    updated_at: t.last_message_at,
    last_message_at: t.last_message_at,
    closed_at: t.closed_at,
  };
}

function toMessage(ticketId: string, m: RemoteMessage): SupportMessageRow {
  return { id: m.id, ticket_id: ticketId, author: m.author, author_name: m.author_name, author_email: null, body: m.body, created_at: m.created_at };
}

function envelope(tenant: SupportTenant, requester: SupportRequester, onlyOwnUserId: string | null) {
  return {
    tenant: { id: tenant.id, name: tenant.name },
    requester: { userId: requester.userId, name: requester.name, email: requester.email, role: requester.role },
    onlyOwn: onlyOwnUserId !== null,
  };
}

export async function listTenantTickets(
  mode: SupportMode,
  tenant: SupportTenant,
  requester: SupportRequester,
  onlyOwnUserId: string | null,
): Promise<SupportTicketRow[]> {
  if (!remote(mode)) return local.listTenantTickets(mode, tenant, onlyOwnUserId);
  const answer = await callCore<{ tickets: RemoteTicket[] }>("/v1/support", { op: "list", ...envelope(tenant, requester, onlyOwnUserId) });
  if (!answer.ok) throw new Error(answer.message ?? UNAVAILABLE);
  return answer.data.tickets.map((t) => toRow(tenant, t));
}

export async function getTenantThread(
  mode: SupportMode,
  tenant: SupportTenant,
  requester: SupportRequester,
  id: string,
  onlyOwnUserId: string | null,
): Promise<SupportThread | null> {
  if (!remote(mode)) return local.getTenantThread(mode, tenant, id, onlyOwnUserId);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const answer = await callCore<{ ticket: RemoteTicket; messages: RemoteMessage[] }>("/v1/support", {
    op: "get",
    ticketId: id,
    ...envelope(tenant, requester, onlyOwnUserId),
  });
  if (!answer.ok) {
    if (answer.status === 404) return null;
    throw new Error(answer.message ?? UNAVAILABLE);
  }
  return { ticket: toRow(tenant, answer.data.ticket), messages: answer.data.messages.map((m) => toMessage(id, m)) };
}

export async function createTicket(
  mode: SupportMode,
  input: { tenant: SupportTenant; requester: SupportRequester; subject: string; category: SupportCategory; body: string },
  now: Date,
): Promise<SupportResult<SupportTicketRow>> {
  if (!remote(mode)) return local.createTicket(mode, input, now);
  const answer = await callCore<{ ticket: RemoteTicket }>("/v1/support", {
    op: "create",
    subject: input.subject,
    category: input.category,
    body: input.body,
    ...envelope(input.tenant, input.requester, null),
  });
  if (!answer.ok) return { ok: false, message: answer.status === 409 && answer.message ? answer.message : "Your request could not be sent. Please try again." };
  return { ok: true, data: toRow(input.tenant, answer.data.ticket) };
}

export async function addCustomerMessage(
  mode: SupportMode,
  tenant: SupportTenant,
  requester: SupportRequester,
  thread: SupportThread,
  onlyOwnUserId: string | null,
  body: string,
  now: Date,
): Promise<SupportResult<null>> {
  if (!remote(mode)) return local.addCustomerMessage(mode, thread, { name: requester.name, email: requester.email }, body, now);
  const answer = await callCore<{ ok: true }>("/v1/support", {
    op: "reply",
    ticketId: thread.ticket.id,
    body,
    ...envelope(tenant, requester, onlyOwnUserId),
  });
  return answer.ok ? { ok: true, data: null } : { ok: false, message: "Your reply could not be sent. Please try again." };
}
