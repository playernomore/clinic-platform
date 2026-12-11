import { NextResponse, type NextRequest } from "next/server";

import { demoChatReceiveUpload } from "@/lib/demo/chat-store";
import { DEMO_MAX_CHAT_FILE_BYTES } from "@/lib/chat/rules";
import { DEMO_STAFF_COOKIE, hasDemoStaffSession } from "@/lib/staff/session";

/**
 * DEMO MODE ONLY (no Supabase configured): stands in for the signed upload
 * URL of a staff chat file. Files stay in memory, up to 10 MB.
 */
export async function PUT(request: NextRequest, { params }: RouteContext<"/api/demo/chat-uploads/[key]">) {
  if (!hasDemoStaffSession(request.cookies.get(DEMO_STAFF_COOKIE)?.value)) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > DEMO_MAX_CHAT_FILE_BYTES) {
    return NextResponse.json({ error: "file_too_large" }, { status: 413 });
  }
  const { key } = await params;
  const bytes = new Uint8Array(await request.arrayBuffer());
  const mime = (request.headers.get("content-type") ?? "").split(";")[0].trim();
  const error = demoChatReceiveUpload(key, bytes, mime, new Date());
  if (error) return NextResponse.json({ error }, { status: 400 });
  return NextResponse.json({ Key: key });
}
