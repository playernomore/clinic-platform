import { NextResponse } from "next/server";

import { renderDataProcessingAgreement, renderPrivacyNotice } from "@/lib/export/privacy-kit";
import { privacyKitInput } from "@/lib/settings/privacy";
import { getStaffContext } from "@/lib/staff/context";
import { logAudit } from "@/lib/staff/audit";
import { currentTime } from "@/lib/time";

/** GET /api/privacy/notice | /api/privacy/dpa — the RA 10173 kit as PDF. Owners only. */
export async function GET(_request: Request, { params }: RouteContext<"/api/privacy/[doc]">) {
  const { doc } = await params;
  if (doc !== "notice" && doc !== "dpa") return new NextResponse("Not found.", { status: 404 });
  const ctx = await getStaffContext();
  if (!ctx) return new NextResponse("Sign in first.", { status: 401 });
  if (ctx.role !== "owner") return new NextResponse("Only the clinic owner can print these.", { status: 403 });
  const now = currentTime();
  const input = privacyKitInput(ctx, now);
  if (!input) return new NextResponse("Name the Data Protection Officer in Settings > Privacy first.", { status: 409 });

  const bytes = doc === "notice" ? await renderPrivacyNotice(input) : await renderDataProcessingAgreement(input);
  await logAudit(ctx, "privacy.kit_printed", "clinics", ctx.clinic.id, { document: doc }, now);
  return new NextResponse(new Blob([bytes as BlobPart], { type: "application/pdf" }), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${doc === "notice" ? "privacy-notice" : "data-processing-agreement"}.pdf"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
