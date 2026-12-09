import { NextResponse } from "next/server";

import { readPaymentProof } from "@/lib/portal/staff";
import { isUuid } from "@/lib/records/rules";
import { logAudit } from "@/lib/staff/audit";
import { getStaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";

/** GET /api/appointments/:id/payment-proof — the patient's uploaded screenshot, for clinic staff. */
export async function GET(_request: Request, { params }: RouteContext<"/api/appointments/[id]/payment-proof">) {
  const { id } = await params;
  const ctx = await getStaffContext();
  if (!ctx) return new NextResponse("Sign in first.", { status: 401 });
  if (!isUuid(id)) return new NextResponse("Not found", { status: 404 });
  const now = currentTime();
  const image = await readPaymentProof(ctx, id, now);
  if (!image) return new NextResponse("Not found", { status: 404 });
  await logAudit(ctx, "appointment.payment_proof_viewed", "appointments", id, {}, now);
  return new NextResponse(new Blob([image.bytes as BlobPart], { type: image.mime }), {
    headers: {
      "content-type": image.mime,
      "content-disposition": "inline",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
    },
  });
}
