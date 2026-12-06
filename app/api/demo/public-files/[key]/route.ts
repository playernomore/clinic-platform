import { NextResponse, type NextRequest } from "next/server";

import { demoReadImage, demoReceiveImage } from "@/lib/demo/clinic-registry";
import { MAX_IMAGE_BYTES } from "@/lib/settings/site";
import { DEMO_STAFF_COOKIE, hasDemoStaffSession, isDemoStaffEnabled } from "@/lib/staff/session";

/**
 * DEMO MODE ONLY: stands in for the public clinic-public bucket. PUT is the
 * signed upload (demo owner session + a one-time key from the server action);
 * GET serves the image publicly, like a Supabase public URL. Images stay in
 * memory. With Supabase configured this route is off.
 */
export async function PUT(request: NextRequest, { params }: RouteContext<"/api/demo/public-files/[key]">) {
  if (!hasDemoStaffSession(request.cookies.get(DEMO_STAFF_COOKIE)?.value)) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  if (Number(request.headers.get("content-length") ?? "0") > MAX_IMAGE_BYTES) {
    return NextResponse.json({ error: "file_too_large" }, { status: 413 });
  }
  const { key } = await params;
  const bytes = new Uint8Array(await request.arrayBuffer());
  const mime = (request.headers.get("content-type") ?? "").split(";")[0].trim();
  const error = demoReceiveImage(key, bytes, mime, new Date());
  if (error) return NextResponse.json({ error }, { status: 400 });
  return NextResponse.json({ Key: key });
}

export async function GET(_request: NextRequest, { params }: RouteContext<"/api/demo/public-files/[key]">) {
  if (!isDemoStaffEnabled()) return new NextResponse("Not found", { status: 404 });
  const { key } = await params;
  const image = demoReadImage(key);
  if (!image) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Blob([image.bytes as BlobPart], { type: image.mime }), {
    headers: {
      "content-type": image.mime,
      "cache-control": "public, max-age=3600",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'",
    },
  });
}
