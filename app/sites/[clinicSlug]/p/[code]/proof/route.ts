import { NextResponse } from "next/server";

import { uploadPaymentProof } from "@/lib/portal/portal";
import { PAYMENT_PROOF_MAX_BYTES } from "@/lib/portal/rules";
import { isUuid } from "@/lib/records/rules";
import { portalFailureMessage, preparePortal } from "../shared";

/** POST /p/:code/proof (multipart: last4, appointmentId, file): a PNG/JPG proof of payment. */
export async function POST(request: Request, { params }: RouteContext<"/sites/[clinicSlug]/p/[code]/proof">) {
  const { clinicSlug, code } = await params;
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > PAYMENT_PROOF_MAX_BYTES + 64 * 1024) {
    return NextResponse.json({ message: "The image is too large. The limit is 5 MB." }, { status: 413 });
  }
  const form = await request.formData().catch(() => null);
  const ready = await preparePortal({ slug: clinicSlug, code, last4: form?.get("last4") });
  if ("error" in ready) return NextResponse.json({ message: ready.error }, { status: 400 });
  const appointmentId = form?.get("appointmentId");
  const file = form?.get("file");
  if (typeof appointmentId !== "string" || !isUuid(appointmentId) || !(file instanceof File)) {
    return NextResponse.json({ message: "Choose a photo or screenshot of your payment." }, { status: 400 });
  }
  if (file.size > PAYMENT_PROOF_MAX_BYTES) {
    return NextResponse.json({ message: "The image is too large. The limit is 5 MB." }, { status: 413 });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const result = await uploadPaymentProof(ready.code, ready.last4, appointmentId, ready.site.clinic.id, bytes, ready.now);
  if (!result.ok) {
    if (result.error === "bad_image") {
      return NextResponse.json({ message: "Use a clear PNG or JPG screenshot, up to 5 MB." }, { status: 400 });
    }
    const { message, lockedOut } = portalFailureMessage(result, ready.site.theme.phone);
    return NextResponse.json({ message, lockedOut: !!lockedOut }, { status: 403 });
  }
  return NextResponse.json({ message: "Thank you. The clinic will check your payment and release your documents." });
}
