import { NextResponse, type NextRequest } from "next/server";

import { getChatFileUrl } from "@/lib/chat/data";
import { isUuid } from "@/lib/records/rules";
import { getStaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";

/**
 * Stable link to a chat file: checks access (RLS) and redirects to a
 * 15-minute signed URL. ?mode=preview for inline image thumbnails (not
 * logged), open (new tab) or download; open and download are audited.
 */
export async function GET(request: NextRequest, { params }: RouteContext<"/api/chat/files/[id]">) {
  const { id } = await params;
  const ctx = await getStaffContext();
  if (!ctx || !isUuid(id)) return new NextResponse("Not found", { status: 404 });
  const raw = request.nextUrl.searchParams.get("mode");
  const mode = raw === "preview" || raw === "download" ? raw : "open";
  const url = await getChatFileUrl(ctx, id, mode, currentTime());
  if (!url) return new NextResponse("This file is no longer available.", { status: 404 });
  const response = NextResponse.redirect(new URL(url, request.url), 303);
  // Previews can be cached a little (the signed URL lives 15 minutes); the rest never.
  response.headers.set("cache-control", mode === "preview" ? "private, max-age=600" : "private, no-store");
  return response;
}
