import { NextResponse } from "next/server";

import { getPlatformAdmin } from "@/lib/admin/auth";
import { isUuid } from "@/lib/records/rules";
import { proofImageUrl } from "@/lib/subscription/proofs";

/** GET /api/admin/subscription-proofs/:id: the proof screenshot via a 2-minute signed link. VELTY Admin only. */
export async function GET(_request: Request, { params }: RouteContext<"/api/admin/subscription-proofs/[paymentId]">) {
  const admin = await getPlatformAdmin();
  if (!admin || admin.mode === "demo") return new NextResponse("Not found.", { status: 404 });
  const { paymentId } = await params;
  if (!isUuid(paymentId)) return new NextResponse("Not found.", { status: 404 });
  const url = await proofImageUrl(paymentId);
  if (!url) return new NextResponse("Not found.", { status: 404 });
  return NextResponse.redirect(url, { headers: { "cache-control": "private, no-store" } });
}
