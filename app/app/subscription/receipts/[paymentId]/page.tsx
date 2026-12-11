import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { PrintButton } from "@/components/subscription/print-button";
import { Button } from "@/components/ui/button";
import { requireStaffContext } from "@/lib/staff/context";
import { getPayment, lineItems } from "@/lib/subscription/data";
import { LETTERHEAD } from "@/lib/subscription/email-template";
import { formatManilaDay, formatPhp, methodLabel } from "@/lib/subscription/rules";

export const metadata: Metadata = { title: "Receipt" };

/**
 * A printable acknowledgement receipt for one subscription payment (024).
 * Owners of the clinic only. Colours and wording come from LETTERHEAD, the
 * same tokens as the emailed receipt.
 */
export default function ReceiptPage({ params }: PageProps<"/app/subscription/receipts/[paymentId]">) {
  return (
    <Suspense fallback={<p className="text-muted-foreground">Loading receipt…</p>}>
      <ReceiptView params={params} />
    </Suspense>
  );
}

async function ReceiptView({ params }: { params: Promise<{ paymentId: string }> }) {
  const [{ paymentId }, ctx] = await Promise.all([params, requireStaffContext()]);
  if (ctx.role !== "owner" || ctx.mode === "demo" || !/^[0-9a-f-]{36}$/i.test(paymentId)) notFound();
  const payment = await getPayment(paymentId);
  if (!payment || payment.clinic_id !== ctx.clinic.id || payment.status !== "paid" || !payment.receipt_number) notFound();
  const items = lineItems(payment);
  const L = LETTERHEAD;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center justify-between print:hidden">
        <Button asChild variant="ghost" size="sm" className="-ml-2">
          <Link href="/app/subscription">
            <ArrowLeft aria-hidden /> Subscription
          </Link>
        </Button>
        <PrintButton />
      </div>
      <article className="overflow-hidden rounded-xl border bg-white shadow-sm print:border-0 print:shadow-none" style={{ fontFamily: L.font, color: L.ink }}>
        <header className="flex items-start justify-between gap-4 px-8 py-6" style={{ background: L.blue, color: L.white }}>
          <div>
            <p className="text-xl font-extrabold">{L.company}</p>
            <p className="text-sm opacity-90">
              {L.address} · {L.website} · {L.email}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs font-bold tracking-wider uppercase opacity-90">{L.receiptTitle}</p>
            <p className="text-lg font-bold">{payment.receipt_number}</p>
          </div>
        </header>
        <div className="space-y-6 px-8 py-6 text-sm">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="text-xs font-semibold uppercase" style={{ color: L.muted }}>Received from</p>
              <p className="font-semibold">{ctx.clinic.name}</p>
              {payment.bill_to_email && <p style={{ color: L.muted }}>{payment.bill_to_email}</p>}
            </div>
            <div className="sm:text-right">
              <p className="text-xs font-semibold uppercase" style={{ color: L.muted }}>Date paid</p>
              <p className="font-semibold">{formatManilaDay(payment.paid_at ?? payment.created_at)}</p>
              <p style={{ color: L.muted }}>
                {methodLabel(payment.method)}
                {payment.reference ? ` · Ref ${payment.reference}` : ""}
              </p>
            </div>
          </div>
          <table className="w-full border-collapse">
            <thead>
              <tr style={{ borderBottom: `1px solid ${L.line}`, color: L.muted }}>
                <th className="py-2 text-left font-semibold">Description</th>
                <th className="py-2 text-right font-semibold">Amount</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.label} style={{ borderBottom: `1px solid ${L.line}` }}>
                  <td className="py-2 pr-4">{item.label}</td>
                  <td className="py-2 text-right">{formatPhp(item.amount_php)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td className="pt-3 font-bold">Total paid</td>
                <td className="pt-3 text-right text-lg font-extrabold" style={{ color: L.blueDark }}>
                  {formatPhp(Number(payment.amount_php))}
                </td>
              </tr>
            </tfoot>
          </table>
          <p>
            Subscription period: {formatManilaDay(payment.period_start ?? payment.created_at)} to{" "}
            {formatManilaDay(payment.period_end ?? payment.created_at)}.
          </p>
          <p className="text-xs" style={{ color: L.muted }}>{L.receiptNote}</p>
        </div>
      </article>
    </div>
  );
}
