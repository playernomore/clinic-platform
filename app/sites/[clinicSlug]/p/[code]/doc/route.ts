import { NextResponse } from "next/server";

import { portalDocument } from "@/lib/portal/portal";
import { isUuid } from "@/lib/records/rules";
import { portalFailureMessage, preparePortal } from "../shared";

/** POST /p/:code/doc (form: last4, recordId): the patient's e-Rx, lab request or certificate. */
export async function POST(request: Request, { params }: RouteContext<"/sites/[clinicSlug]/p/[code]/doc">) {
  const { clinicSlug, code } = await params;
  const form = await request.formData().catch(() => null);
  const recordId = form?.get("recordId");
  const ready = await preparePortal({ slug: clinicSlug, code, last4: form?.get("last4") });
  if ("error" in ready) return NextResponse.json({ message: ready.error }, { status: 400 });
  if (typeof recordId !== "string" || !isUuid(recordId)) return NextResponse.json({ message: "Not found" }, { status: 404 });

  const result = await portalDocument(ready.code, ready.last4, recordId, ready.site.clinic.id, ready.now);
  if (!result.ok) {
    const { message, lockedOut } = portalFailureMessage(result, ready.site.theme.phone);
    return NextResponse.json({ message, lockedOut: !!lockedOut }, { status: result.error === "unpaid" ? 402 : 403 });
  }
  return new NextResponse(new Blob([result.value.bytes as BlobPart], { type: "application/pdf" }), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${result.value.filename}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    },
  });
}
