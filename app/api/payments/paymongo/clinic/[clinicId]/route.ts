import { NextResponse, type NextRequest } from "next/server";

import { isUuid } from "@/lib/records/rules";
import { handleClinicWebhook } from "@/lib/video/clinic-paymongo";

/**
 * 035: a clinic's own PayMongo webhook (created for the clinic when the owner
 * connects PayMongo in Settings > Video consults). Checked with that clinic's
 * signing secret on the raw body; the payment is then read back from PayMongo
 * before the patient is put in the doctor's line.
 */
export async function POST(request: NextRequest, { params }: RouteContext<"/api/payments/paymongo/clinic/[clinicId]">) {
  const { clinicId } = await params;
  if (!isUuid(clinicId)) return new NextResponse("not_found", { status: 404 });
  const raw = await request.text();
  if (raw.length > 256_000) return new NextResponse("too_large", { status: 413 });
  try {
    const result = await handleClinicWebhook(clinicId, raw, request.headers.get("paymongo-signature"));
    return new NextResponse(result.body, { status: result.status });
  } catch (error) {
    console.error("clinic paymongo webhook failed:", error instanceof Error ? error.message : "unknown");
    return new NextResponse("error", { status: 500 });
  }
}
