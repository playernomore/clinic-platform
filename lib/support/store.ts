import "server-only";

import { demoSupport } from "@/lib/demo/support-store";
import { createAdminClient } from "@/lib/supabase/admin";
import type {
  SupportCategory,
  SupportMessageRow,
  SupportProduct,
  SupportStatus,
  SupportTicketRow,
} from "@/types/database";

import { emailCustomerReply, emailNewTicket, emailStaffReply } from "./email";

/**
 * Support tickets (025) for every VELTY product, kept in the Control Panel's
 * database. Supabase: service-role client, only ever called after the caller
 * has checked who is asking (clinic staff context, platform admin, or a signed
 * VELTYStudio request). Demo: the in-memory store, and no emails.
 */

export type SupportMode = "supabase" | "demo";

export type SupportTenant = { product: SupportProduct; id: string; name: string };

export type SupportRequester = {
  userId: string | null;
  name: string | null;
  email: string;
  role: string | null;
};

export type SupportThread = { ticket: SupportTicketRow; messages: SupportMessageRow[] };

export type SupportResult<T> = { ok: true; data: T } | { ok: false; message: string };

const UUID = /^[0-9a-f-]{36}$/i;

function byLatest(rows: SupportTicketRow[]): SupportTicketRow[] {
  return [...rows].sort((a, b) => b.last_message_at.localeCompare(a.last_message_at));
}

// -----------------------------------------------------------------------------
// Reads
// -----------------------------------------------------------------------------

/**
 * A clinic's or studio's tickets. `requesterUserId` limits the list to one
 * person's own tickets (staff who are not the owner).
 */
export async function listTenantTickets(
  mode: SupportMode,
  tenant: Pick<SupportTenant, "product" | "id">,
  requesterUserId: string | null = null,
): Promise<SupportTicketRow[]> {
  if (mode === "demo") {
    return byLatest(
      [...demoSupport().tickets.values()].filter(
        (t) =>
          t.product === tenant.product &&
          t.tenant_id === tenant.id &&
          (!requesterUserId || t.requester_user_id === requesterUserId),
      ),
    );
  }
  let query = createAdminClient()
    .from("support_tickets")
    .select("*")
    .eq("product", tenant.product)
    .eq("tenant_id", tenant.id)
    .order("last_message_at", { ascending: false })
    .limit(200);
  if (requesterUserId) query = query.eq("requester_user_id", requesterUserId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** Any ticket with its messages (the Control Panel). */
export async function getThread(mode: SupportMode, id: string): Promise<SupportThread | null> {
  if (!UUID.test(id)) return null;
  if (mode === "demo") {
    const store = demoSupport();
    const ticket = store.tickets.get(id);
    if (!ticket) return null;
    const messages = store.messages
      .filter((message) => message.ticket_id === id)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    return { ticket, messages };
  }
  const db = createAdminClient();
  const [{ data: ticket }, { data: messages }] = await Promise.all([
    db.from("support_tickets").select("*").eq("id", id).maybeSingle(),
    db.from("support_messages").select("*").eq("ticket_id", id).order("created_at", { ascending: true }),
  ]);
  return ticket ? { ticket, messages: messages ?? [] } : null;
}

/** A ticket only when it belongs to this clinic or studio (and to this person, when given). */
export async function getTenantThread(
  mode: SupportMode,
  tenant: Pick<SupportTenant, "product" | "id">,
  id: string,
  requesterUserId: string | null = null,
): Promise<SupportThread | null> {
  const thread = await getThread(mode, id);
  if (!thread) return null;
  const { ticket } = thread;
  if (ticket.product !== tenant.product || ticket.tenant_id !== tenant.id) return null;
  if (requesterUserId && ticket.requester_user_id !== requesterUserId) return null;
  return thread;
}

export async function listAllTickets(mode: SupportMode): Promise<SupportTicketRow[]> {
  if (mode === "demo") return byLatest([...demoSupport().tickets.values()]);
  const { data, error } = await createAdminClient()
    .from("support_tickets")
    .select("*")
    .order("last_message_at", { ascending: false })
    .limit(1000);
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** Tickets that need a reply from the VELTY team (nav badge). */
export async function countOpenTickets(mode: SupportMode): Promise<number> {
  if (mode === "demo") return [...demoSupport().tickets.values()].filter((t) => t.status === "open").length;
  const { count } = await createAdminClient()
    .from("support_tickets")
    .select("id", { count: "exact", head: true })
    .eq("status", "open");
  return count ?? 0;
}

// -----------------------------------------------------------------------------
// Writes
// -----------------------------------------------------------------------------

async function insertMessage(
  mode: SupportMode,
  message: Omit<SupportMessageRow, "id" | "created_at">,
  now: Date,
): Promise<SupportMessageRow | null> {
  if (mode === "demo") {
    const row: SupportMessageRow = { ...message, id: crypto.randomUUID(), created_at: now.toISOString() };
    demoSupport().messages.push(row);
    return row;
  }
  const { data, error } = await createAdminClient().from("support_messages").insert(message).select("*").single();
  if (error || !data) {
    console.error("support message failed:", error?.message);
    return null;
  }
  return data;
}

async function updateTicket(
  mode: SupportMode,
  ticket: SupportTicketRow,
  patch: Partial<Pick<SupportTicketRow, "status" | "last_message_at" | "closed_at">>,
  now: Date,
): Promise<SupportTicketRow | null> {
  if (mode === "demo") {
    const next = { ...ticket, ...patch, updated_at: now.toISOString() };
    demoSupport().tickets.set(ticket.id, next);
    return next;
  }
  const { data, error } = await createAdminClient()
    .from("support_tickets")
    .update(patch)
    .eq("id", ticket.id)
    .select("*")
    .single();
  if (error || !data) {
    console.error("support ticket update failed:", error?.message);
    return null;
  }
  return data;
}

export async function createTicket(
  mode: SupportMode,
  input: {
    tenant: SupportTenant;
    requester: SupportRequester;
    subject: string;
    category: SupportCategory;
    body: string;
  },
  now: Date,
): Promise<SupportResult<SupportTicketRow>> {
  const fields = {
    product: input.tenant.product,
    tenant_id: input.tenant.id,
    tenant_name: input.tenant.name.slice(0, 160),
    requester_user_id: input.requester.userId,
    requester_name: input.requester.name?.slice(0, 120) || null,
    requester_email: input.requester.email.toLowerCase(),
    requester_role: input.requester.role?.slice(0, 40) || null,
    subject: input.subject,
    category: input.category,
  };

  let ticket: SupportTicketRow;
  if (mode === "demo") {
    const store = demoSupport();
    const at = now.toISOString();
    ticket = {
      ...fields,
      id: crypto.randomUUID(),
      number: store.nextNumber++,
      status: "open",
      created_at: at,
      updated_at: at,
      last_message_at: at,
      closed_at: null,
    };
    store.tickets.set(ticket.id, ticket);
  } else {
    // At most 10 new tickets per clinic or studio per hour (a stuck button or a script).
    const db = createAdminClient();
    const { count } = await db
      .from("support_tickets")
      .select("id", { count: "exact", head: true })
      .eq("product", fields.product)
      .eq("tenant_id", fields.tenant_id)
      .gte("created_at", new Date(now.getTime() - 3_600_000).toISOString());
    if ((count ?? 0) >= 10) return { ok: false, message: "Too many new requests in the last hour. Please add to an open ticket instead." };
    const { data, error } = await db.from("support_tickets").insert(fields).select("*").single();
    if (error || !data) return { ok: false, message: "Your request could not be sent. Please try again." };
    ticket = data;
  }

  const message = await insertMessage(
    mode,
    {
      ticket_id: ticket.id,
      author: "customer",
      author_name: fields.requester_name,
      author_email: fields.requester_email,
      body: input.body,
    },
    now,
  );
  if (!message) return { ok: false, message: "Your request could not be sent. Please try again." };
  if (mode === "supabase") await emailNewTicket(ticket, message);
  return { ok: true, data: ticket };
}

/** The customer adds a message. A closed or answered ticket goes back to "Needs reply". */
export async function addCustomerMessage(
  mode: SupportMode,
  thread: SupportThread,
  author: { name: string | null; email: string },
  body: string,
  now: Date,
): Promise<SupportResult<null>> {
  const message = await insertMessage(
    mode,
    { ticket_id: thread.ticket.id, author: "customer", author_name: author.name, author_email: author.email, body },
    now,
  );
  if (!message) return { ok: false, message: "Your reply could not be sent. Please try again." };
  const ticket = await updateTicket(mode, thread.ticket, { status: "open", last_message_at: message.created_at, closed_at: null }, now);
  if (mode === "supabase" && ticket) await emailCustomerReply(ticket, message);
  return { ok: true, data: null };
}

/** A VELTY team member answers; the customer gets the answer by email and in their app. */
export async function addStaffReply(
  mode: SupportMode,
  thread: SupportThread,
  author: { name: string | null; email: string | null },
  body: string,
  close: boolean,
  now: Date,
): Promise<SupportResult<null>> {
  const message = await insertMessage(
    mode,
    { ticket_id: thread.ticket.id, author: "staff", author_name: author.name, author_email: author.email, body },
    now,
  );
  if (!message) return { ok: false, message: "The reply could not be saved." };
  const status: SupportStatus = close ? "closed" : "waiting";
  const ticket = await updateTicket(
    mode,
    thread.ticket,
    { status, last_message_at: message.created_at, closed_at: close ? now.toISOString() : null },
    now,
  );
  if (mode === "supabase" && ticket) await emailStaffReply(ticket, message, close);
  return { ok: true, data: null };
}

export async function setTicketStatus(
  mode: SupportMode,
  thread: SupportThread,
  status: SupportStatus,
  now: Date,
): Promise<SupportResult<null>> {
  const ticket = await updateTicket(
    mode,
    thread.ticket,
    { status, closed_at: status === "closed" ? now.toISOString() : null },
    now,
  );
  return ticket ? { ok: true, data: null } : { ok: false, message: "The ticket could not be updated." };
}
