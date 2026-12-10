import { NextResponse, type NextRequest } from "next/server";

import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verifyPlatformSignature } from "@/lib/platform/signature";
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
 * Support tickets for VELTYStudio (025). The tickets live here, in the Control
 * Panel's database; VELTYStudio's Support page calls this endpoint with a signed
 * request (lib/platform/signature.ts, same VELTY_PLATFORM_SECRET as the
 * Control Panel's calls to VELTYStudio). VELTYStudio has already checked the
 * signed-in user and their studio; this route trusts that signed claim.
 *
 * POST JSON: { op: "list" | "get" | "create" | "reply", studio: { id, name },
 *   requester: { userId, name, email, role }, onlyOwn, ticketId?, subject?, category?, body? }
 */

const PATH = "/api/platform/v1/support";
const ID = /^[0-9a-zA-Z-]{1,64}$/;

type Payload = {
  op?: unknown;
  studio?: { id?: unknown; name?: unknown };
  requester?: { userId?: unknown; name?: unknown; email?: unknown; role?: unknown };
  onlyOwn?: unknown;
  ticketId?: unknown;
  subject?: unknown;
  category?: unknown;
  body?: unknown;
};

function fail(status: number, message: string) {
  return NextResponse.json({ message }, { status, headers: { "cache-control": "no-store" } });
}

function str(value: unknown, max: number): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
}

export async function POST(request: NextRequest) {
  const secret = process.env.VELTY_PLATFORM_SECRET ?? "";
  if (secret.length < 32) return fail(404, "Not found");

  const raw = await request.text();
  if (raw.length > 20_000) return fail(413, "Too large");
  const ok = await verifyPlatformSignature({
    secret,
    method: "POST",
    path: PATH,
    body: raw,
    timestamp: request.headers.get(TIMESTAMP_HEADER),
    signature: request.headers.get(SIGNATURE_HEADER),
    nowSeconds: Math.floor(Date.now() / 1000),
  });
  if (!ok) return fail(401, "Bad signature");

  let payload: Payload;
  try {
    payload = JSON.parse(raw) as Payload;
  } catch {
    return fail(400, "Bad JSON");
  }

  const studioId = str(payload.studio?.id, 64);
  const studioName = str(payload.studio?.name, 160);
  const email = str(payload.requester?.email, 160)?.toLowerCase() ?? null;
  const userId = str(payload.requester?.userId, 64);
  if (!studioId || !ID.test(studioId) || !studioName || !email || !isEmail(email) || !userId) {
    return fail(400, "Missing studio or requester");
  }
  const tenant: SupportTenant = { product: "studio", id: studioId, name: studioName };
  const requester: SupportRequester = {
    userId,
    name: str(payload.requester?.name, 120),
    email,
    role: str(payload.requester?.role, 40),
  };
  const onlyOwn = payload.onlyOwn === false ? null : userId;
  const now = currentTime();

  try {
    switch (payload.op) {
      case "list":
        return NextResponse.json({ tickets: await listTenantTickets("supabase", tenant, onlyOwn) });
      case "get": {
        const thread = await getTenantThread("supabase", tenant, String(payload.ticketId ?? ""), onlyOwn);
        return thread ? NextResponse.json(thread) : fail(404, "Ticket not found.");
      }
      case "create": {
        const subject = parseSubject(payload.subject);
        if (!subject.ok) return fail(400, subject.error);
        const body = parseBody(payload.body);
        if (!body.ok) return fail(400, body.error);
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
        return result.ok ? NextResponse.json({ ticket: result.data }) : fail(429, result.message);
      }
      case "reply": {
        const thread = await getTenantThread("supabase", tenant, String(payload.ticketId ?? ""), onlyOwn);
        if (!thread) return fail(404, "Ticket not found.");
        const body = parseBody(payload.body);
        if (!body.ok) return fail(400, body.error);
        const result = await addCustomerMessage("supabase", thread, { name: requester.name, email }, body.value, now);
        return result.ok ? NextResponse.json({ ok: true }) : fail(500, result.message);
      }
      default:
        return fail(400, "Unknown op");
    }
  } catch (error) {
    console.error("support api failed:", error instanceof Error ? error.message : "unknown");
    return fail(500, "Support is not available right now.");
  }
}
