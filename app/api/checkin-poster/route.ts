import { NextResponse } from "next/server";

import { clinicPublicUrl } from "@/lib/booking/manage-rules";
import { renderCheckInPoster } from "@/lib/export/poster";
import { getStaffContext } from "@/lib/staff/context";

/** GET /api/checkin-poster?branch=Name — A4 lobby poster with the /checkin QR code. */
export async function GET(request: Request) {
  const ctx = await getStaffContext();
  if (!ctx) return new NextResponse("Sign in first.", { status: 401 });
  const requested = new URL(request.url).searchParams.get("branch");
  const names = ctx.theme.branches.map((branch) => branch.name);
  const branch = requested && names.includes(requested) ? requested : names.length === 1 ? names[0] : null;
  const path = branch && names.length > 1 ? `/checkin?branch=${encodeURIComponent(branch)}` : "/checkin";
  let url = clinicPublicUrl({ slug: ctx.clinic.slug, custom_domain: null }, path);
  if (url.startsWith("/")) url = `${new URL(request.url).origin}${url}`;

  const bytes = await renderCheckInPoster({
    clinicName: ctx.clinic.name,
    branch: names.length > 1 ? branch : null,
    url,
    primaryColor: ctx.theme.primaryColor,
    selfWalkIns: ctx.theme.selfWalkIns,
  });
  const file = `checkin-poster${branch && names.length > 1 ? `-${branch.toLowerCase().replace(/[^a-z0-9]+/g, "-")}` : ""}.pdf`;
  return new NextResponse(new Blob([bytes as BlobPart], { type: "application/pdf" }), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${file}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
