import { NextResponse, type NextRequest } from "next/server";

import { demoChatReadFile } from "@/lib/demo/chat-store";
import { DEMO_STAFF_COOKIE, hasDemoStaffSession } from "@/lib/staff/session";

/** DEMO MODE ONLY: stands in for a 15-minute signed link to a staff chat file. */
export async function GET(request: NextRequest, { params }: RouteContext<"/api/demo/chat-files/[key]">) {
  if (!hasDemoStaffSession(request.cookies.get(DEMO_STAFF_COOKIE)?.value)) {
    return new NextResponse("Not found", { status: 404 });
  }
  const { key } = await params;
  const file = demoChatReadFile(key, new Date());
  if (!file) return new NextResponse("This link has expired.", { status: 404 });
  const disposition = file.download
    ? `attachment; filename*=UTF-8''${encodeURIComponent(file.download)}`
    : "inline";
  return new NextResponse(new Blob([file.bytes as BlobPart], { type: file.mime }), {
    headers: {
      "content-type": file.mime,
      "content-disposition": disposition,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
