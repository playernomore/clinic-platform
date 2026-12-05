import { NextResponse, type NextRequest } from "next/server";

import { demoReceiveUpload } from "@/lib/demo/staff-store";
import { DEMO_MAX_RECORD_BYTES } from "@/lib/records/rules";
import { DEMO_STAFF_COOKIE, hasDemoStaffSession } from "@/lib/staff/session";

/**
 * DEMO MODE ONLY (no Supabase configured): stands in for the Supabase Storage
 * signed upload URL so the sales demo can show real uploads. Files stay in
 * memory and are capped at 10 MB. With Supabase configured this route is off
 * and the browser uploads straight to Supabase Storage.
 */
export async function PUT(request: NextRequest, { params }: RouteContext<"/api/demo/uploads/[key]">) {
  if (!hasDemoStaffSession(request.cookies.get(DEMO_STAFF_COOKIE)?.value)) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > DEMO_MAX_RECORD_BYTES) {
    return NextResponse.json({ error: "file_too_large" }, { status: 413 });
  }
  const { key } = await params;
  const bytes = new Uint8Array(await request.arrayBuffer());
  const mime = (request.headers.get("content-type") ?? "").split(";")[0].trim();
  const error = demoReceiveUpload(key, bytes, mime, new Date());
  if (error) return NextResponse.json({ error }, { status: 400 });
  return NextResponse.json({ Key: key });
}
