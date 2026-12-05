import { NextResponse, type NextRequest } from "next/server";

import { demoReadFile } from "@/lib/demo/staff-store";
import { DEMO_STAFF_COOKIE, hasDemoStaffSession } from "@/lib/staff/session";

/** DEMO MODE ONLY: stands in for a 15-minute Supabase signed download URL. */
export async function GET(request: NextRequest, { params }: RouteContext<"/api/demo/files/[key]">) {
  if (!hasDemoStaffSession(request.cookies.get(DEMO_STAFF_COOKIE)?.value)) {
    return new NextResponse("Not found", { status: 404 });
  }
  const { key } = await params;
  const file = demoReadFile(key, new Date());
  if (!file) return new NextResponse("This link has expired.", { status: 404 });
  return new NextResponse(new Blob([file.bytes as BlobPart], { type: file.mime }), {
    headers: {
      "content-type": file.mime,
      "content-disposition": "inline",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
