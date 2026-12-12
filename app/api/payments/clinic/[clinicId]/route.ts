import { NextResponse } from "next/server";

import { handleClinicWebhook } from "@/lib/payments/online";
import { isUuid } from "@/lib/records/rules";

/**
 * PayMongo webhook for one clinic's OWN PayMongo account (Online payments add-on, 035).
 * VELTY Care creates it for the clinic when the owner connects PayMongo; the signature is
 * checked with that clinic's webhook secret, then the session is read back from PayMongo.
 */
export async function POST(request: Request, { params }: RouteContext<"/api/payments/clinic/[clinicId]">) {
  const { clinicId } = await params;
  if (!isUuid(clinicId)) return new NextResponse("not_found", { status: 404 });
  const raw = await request.text();
  if (raw.length > 256_000) return new NextResponse("too_large", { status: 413 });
  try {
    const result = await handleClinicWebhook(clinicId, raw, request.headers.get("paymongo-signature"));
    return new NextResponse(result.body, { status: result.status });
  } catch (error) {
    console.error("clinic paymongo webhook failed:", error instanceof Error ? error.message : "unknown");
    // 500 makes PayMongo retry later.
    return new NextResponse("error", { status: 500 });
  }
}
