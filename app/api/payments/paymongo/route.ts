import { NextResponse, type NextRequest } from "next/server";

import { handlePayMongoWebhook } from "@/lib/subscription/data";

/**
 * PayMongo webhook for VELTYCare subscription payments (024).
 * Create it once in PayMongo with the URL
 *   https://veltycare.veltysolutions.com/api/payments/paymongo
 * and the events checkout_session.payment.paid and payment.failed; put its
 * signing secret in PAYMONGO_WEBHOOK_SECRET.
 * The signature is checked on the raw body; then the session is read back
 * from PayMongo before anything is marked paid.
 */
export async function POST(request: NextRequest) {
  const raw = await request.text();
  if (raw.length > 256_000) return new NextResponse("too_large", { status: 413 });
  try {
    const result = await handlePayMongoWebhook(raw, request.headers.get("paymongo-signature"));
    return new NextResponse(result.body, { status: result.status });
  } catch (error) {
    console.error("paymongo webhook failed:", error instanceof Error ? error.message : "unknown");
    // 500 makes PayMongo retry later.
    return new NextResponse("error", { status: 500 });
  }
}
