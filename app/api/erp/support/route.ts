import { NextResponse, type NextRequest } from "next/server";

import { createErpAdminClient, isErpConnected } from "@/lib/erp/client";
import { isEmail, isSupportCategory, parseBody, parseSubject } from "@/lib/support/rules";
import {
  addCustomerMessage,
  createTicket,
  getTenantThread,
  listTenantTickets,
  type SupportRequester,
  type SupportTenant,
} from "@/lib/support/store";
import { currentTime } from "@/lib/time";

/**
 * Support tickets for the Business Management App (VELTY ERP, repo velty-ims).
 * That app is a static web app with no server of its own, so its Support page
 * calls this endpoint straight from the browser with the user's ERP sign-in
 * (Authorization: Bearer <access token>). We check the token with the ERP
 * project's Auth and look up the user's business in its company_members table
 * (service role, lib/erp/client.ts). The owner sees every ticket of their
 * business; staff see their own. Tickets live here with the clinic and studio
 * ones (product 'erp', 026).
 *
 * POST JSON: { op: "list" | "get" | "create" | "reply", ticketId?, subject?, category?, body? }
 *
 * Env: ERP_SUPABASE_URL, ERP_SUPABASE_SERVICE_ROLE_KEY (as for the Control
 * Panel's ERP pages); ERP_APP_ORIGINS, comma-separated origins allowed to call
 * (default https://business.veltysolutions.com).
 */

function allowedOrigins(): string[] {
  return (process.env.ERP_APP_ORIGINS || "https://business.veltysolutions.com")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

function corsHeaders(request: NextRequest): Record<string, string> {
  const origin = request.headers.get("origin") ?? "";
  const headers: Record<string, string> = { "cache-control": "no-store", vary: "Origin" };
  if (origin && allowedOrigins().includes(origin)) {
    headers["access-control-allow-origin"] = origin;
    headers["access-control-allow-methods"] = "POST, OPTIONS";
    headers["access-control-allow-headers"] = "authorization, content-type";
    headers["access-control-max-age"] = "600";
  }
  return headers;
}

function reply(request: NextRequest, body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: corsHeaders(request) });
}

function fail(request: NextRequest, status: number, message: string) {
  return reply(request, { message }, status);
}

export function OPTIONS(request: NextRequest) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(request) });
}

type Payload = { op?: unknown; ticketId?: unknown; subject?: unknown; category?: unknown; body?: unknown };

type Member = { company_id: string; is_owner: boolean; companies: { name: string } | { name: string }[] | null };

export async function POST(request: NextRequest) {
  if (!isErpConnected()) return fail(request, 404, "Support is not available right now.");
  const origin = request.headers.get("origin");
  if (origin && !allowedOrigins().includes(origin)) return fail(request, 403, "Not allowed");

  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1]?.trim();
  if (!token || token.length > 4000) return fail(request, 401, "Please sign in again.");

  const raw = await request.text();
  if (raw.length > 20_000) return fail(request, 413, "Too large");
  let payload: Payload;
  try {
    payload = JSON.parse(raw) as Payload;
  } catch {
    return fail(request, 400, "Bad JSON");
  }

  try {
    const erp = createErpAdminClient();
    const { data: auth, error: authError } = await erp.auth.getUser(token);
    const user = auth?.user;
    const email = user?.email?.toLowerCase() ?? "";
    if (authError || !user || !email || !isEmail(email) || !user.email_confirmed_at) {
      return fail(request, 401, "Please sign in again.");
    }
    const { data: member } = await erp
      .from("company_members")
      .select("company_id, is_owner, companies(name)")
      .eq("email", email)
      .maybeSingle<Member>();
    const company = Array.isArray(member?.companies) ? member?.companies[0] : member?.companies;
    if (!member || !company?.name) return fail(request, 403, "This sign-in has no business yet.");

    const tenant: SupportTenant = { product: "erp", id: member.company_id, name: company.name };
    const meta = (user.user_metadata ?? {}) as { full_name?: unknown };
    const requester: SupportRequester = {
      userId: user.id,
      name: typeof meta.full_name === "string" && meta.full_name.trim() ? meta.full_name.trim().slice(0, 120) : null,
      email,
      role: member.is_owner ? "owner" : "staff",
    };
    const onlyOwn = member.is_owner ? null : user.id;
    const now = currentTime();

    switch (payload.op) {
      case "list":
        return reply(request, { tickets: await listTenantTickets("supabase", tenant, onlyOwn) });
      case "get": {
        const thread = await getTenantThread("supabase", tenant, String(payload.ticketId ?? ""), onlyOwn);
        return thread ? reply(request, thread) : fail(request, 404, "Ticket not found.");
      }
      case "create": {
        const subject = parseSubject(payload.subject);
        if (!subject.ok) return fail(request, 400, subject.error);
        const body = parseBody(payload.body);
        if (!body.ok) return fail(request, 400, body.error);
        const result = await createTicket(
          "supabase",
          {
            tenant,
            requester,
            subject: subject.value,
            category: isSupportCategory(payload.category) ? payload.category : "question",
            body: body.value,
          },
          now,
        );
        return result.ok ? reply(request, { ticket: result.data }) : fail(request, 429, result.message);
      }
      case "reply": {
        const thread = await getTenantThread("supabase", tenant, String(payload.ticketId ?? ""), onlyOwn);
        if (!thread) return fail(request, 404, "Ticket not found.");
        const body = parseBody(payload.body);
        if (!body.ok) return fail(request, 400, body.error);
        const result = await addCustomerMessage("supabase", thread, { name: requester.name, email }, body.value, now);
        return result.ok ? reply(request, { ok: true }) : fail(request, 500, result.message);
      }
      default:
        return fail(request, 400, "Unknown op");
    }
  } catch (error) {
    console.error("erp support api failed:", error instanceof Error ? error.message : "unknown");
    return fail(request, 500, "Support is not available right now.");
  }
}
