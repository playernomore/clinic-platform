import { NextResponse } from "next/server";

import { getPlatformAdmin } from "@/lib/admin/auth";
import { getInvoice } from "@/lib/admin/quotes";
import { renderQuote } from "@/lib/export/quote";
import { isUuid } from "@/lib/records/rules";

/** GET /api/admin/quotes/:id — the quote or invoice as an A4 PDF. Platform admins only. */
export async function GET(_request: Request, { params }: RouteContext<"/api/admin/quotes/[invoiceId]">) {
  const admin = await getPlatformAdmin();
  if (!admin) return new NextResponse("Not found.", { status: 404 });
  const { invoiceId } = await params;
  if (!isUuid(invoiceId)) return new NextResponse("Not found.", { status: 404 });
  const found = await getInvoice(admin, invoiceId);
  if (!found) return new NextResponse("Not found.", { status: 404 });
  const bytes = await renderQuote({
    ...found,
    dateLabel: new Date(found.invoice.created_at).toLocaleDateString("en-PH", {
      month: "long",
      day: "numeric",
      year: "numeric",
      timeZone: "Asia/Manila",
    }),
  });
  return new NextResponse(new Blob([bytes as BlobPart], { type: "application/pdf" }), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${found.invoice.invoice_no}.pdf"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
