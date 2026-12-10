import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Printer } from "lucide-react";

import { InvoiceActions } from "@/components/admin/invoice-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { BILLING_TYPE_LABEL, STATUS_VARIANT } from "@/lib/admin/quote-rules";
import { getInvoice } from "@/lib/admin/quotes";
import { isUuid } from "@/lib/records/rules";
import { formatManilaDate } from "@/lib/format";
import { formatPeso } from "@/lib/utils";

export const metadata: Metadata = { title: "Quote · VELTY Solutions Control Panel" };

export default function InvoicePage({ params }: PageProps<"/admin/quotes/[invoiceId]">) {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Button asChild variant="ghost" size="sm">
        <Link href="/admin/quotes">
          <ArrowLeft aria-hidden /> Quotes & invoices
        </Link>
      </Button>
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <Detail params={params} />
      </Suspense>
    </div>
  );
}

async function Detail({ params }: { params: Promise<{ invoiceId: string }> }) {
  const admin = await requirePlatformAdmin();
  const { invoiceId } = await params;
  if (!isUuid(invoiceId)) notFound();
  const found = await getInvoice(admin, invoiceId);
  if (!found) notFound();
  const { invoice, items } = found;
  const total = items.reduce((sum, item) => sum + Number(item.amount_php), 0);
  const word = invoice.kind === "quote" ? "Quote" : "Invoice";

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle className="flex flex-wrap items-center gap-2 text-xl">
            {word} {invoice.invoice_no}
            <Badge variant={STATUS_VARIANT[invoice.status]} className="capitalize">
              {invoice.status}
            </Badge>
          </CardTitle>
          <CardDescription>
            {invoice.bill_to_name} · {formatManilaDate(invoice.created_at)}
            {invoice.clinic_id && (
              <>
                {" · "}
                <Link href={`/admin/clinics/${invoice.clinic_id}`} className="underline underline-offset-4">
                  Clinic page
                </Link>
              </>
            )}
            {invoice.paid_at && ` · Paid ${formatManilaDate(invoice.paid_at)}`}
            {invoice.payment_reference && ` (${invoice.payment_reference})`}
          </CardDescription>
        </div>
        <Button asChild variant="outline" size="sm">
          <a href={`/api/admin/quotes/${invoice.id}`} target="_blank" rel="noreferrer">
            <Printer aria-hidden /> Print / PDF
          </a>
        </Button>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr className="border-b">
                <th className="py-2 pr-3 font-medium">Item</th>
                <th className="py-2 pr-3 font-medium">Billing</th>
                <th className="py-2 pr-3 text-right font-medium">Qty</th>
                <th className="py-2 pr-3 text-right font-medium">Unit</th>
                <th className="py-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id} className="border-b">
                  <td className="py-2 pr-3">{item.description}</td>
                  <td className="py-2 pr-3 text-muted-foreground">{BILLING_TYPE_LABEL[item.billing_type] ?? item.billing_type}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{item.quantity}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatPeso(Number(item.unit_price_php))}</td>
                  <td className="py-2 text-right tabular-nums">{formatPeso(Number(item.amount_php))}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={4} className="py-3 pr-3 text-right font-semibold">
                  Total
                </td>
                <td className="py-3 text-right text-base font-semibold tabular-nums">{formatPeso(total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        {invoice.notes && <p className="whitespace-pre-line text-sm text-muted-foreground">{invoice.notes}</p>}
        <InvoiceActions id={invoice.id} kind={invoice.kind} status={invoice.status} />
      </CardContent>
    </Card>
  );
}
