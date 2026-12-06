import { NextResponse } from "next/server";

import { isClinician } from "@/lib/consult/notes";
import { storeExport } from "@/lib/export/store";
import { ExportTooLargeError, buildPatientZip } from "@/lib/export/zip";
import { isUuid } from "@/lib/records/rules";
import { logAudit } from "@/lib/staff/audit";
import { getStaffContext } from "@/lib/staff/context";
import { getFullChart } from "@/lib/staff/data";
import { currentTime } from "@/lib/time";

/** Large charts take a while to collect; Vercel Hobby allows up to 60 s. */
export const maxDuration = 60;

/**
 * GET /api/patients/:id/export — one-click ZIP of a patient's chart
 * (RA 10173 access / portability request). Owners and doctors only.
 * Demo mode streams the ZIP; with Supabase it is stored privately and the
 * browser is redirected to a 15-minute signed download link.
 */
export async function GET(_request: Request, { params }: RouteContext<"/api/patients/[id]/export">) {
  const { id } = await params;
  const ctx = await getStaffContext();
  if (!ctx) return new NextResponse("Sign in to export records.", { status: 401 });
  if (!isUuid(id)) return new NextResponse("Not found", { status: 404 });
  if (!isClinician(ctx.role)) {
    return new NextResponse("Only doctors and the clinic owner can export patient records.", { status: 403 });
  }

  const now = currentTime();
  const chart = await getFullChart(ctx, id, now);
  if (!chart) return new NextResponse("Not found", { status: 404 });

  const generatedBy = ctx.mode === "demo" ? "Sales demo (owner)" : `clinic ${ctx.role} (user ${ctx.userId.slice(0, 8)})`;
  let result;
  try {
    result = await buildPatientZip(ctx, chart, generatedBy, now);
  } catch (error) {
    if (error instanceof ExportTooLargeError) {
      return new NextResponse("This chart is too large for a one-click export. Contact support for a full export.", {
        status: 413,
      });
    }
    throw error;
  }

  await logAudit(ctx, "patient.exported", "patients", id, {
    files: result.fileCount,
    notes: result.noteCount,
    missing: result.missing,
    bytes: result.bytes.byteLength,
  }, now);

  const headers = {
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
  };

  if (ctx.mode === "demo") {
    return new NextResponse(new Blob([result.bytes as BlobPart], { type: "application/zip" }), {
      headers: {
        ...headers,
        "content-type": "application/zip",
        "content-disposition": `attachment; filename="${result.fileName}"`,
      },
    });
  }

  const url = await storeExport(ctx.clinic.id, result.bytes, result.fileName, now);
  if (!url) return new NextResponse("The export could not be prepared. Please try again.", { status: 500, headers });
  return NextResponse.redirect(url, { status: 303, headers });
}
