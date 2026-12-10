import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { STATUS_VARIANT } from "@/lib/admin/quote-rules";
import { listInvoices } from "@/lib/admin/quotes";
import { formatManilaDate } from "@/lib/format";
import { formatPeso } from "@/lib/utils";

export const metadata: Metadata = { title: "Quotes & invoices · VELTY Solutions Control Panel" };

export default function QuotesPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Quotes & invoices</h1>
          <p className="mt-1 text-muted-foreground">
            Done-For-You services and add-ons. Marking an invoice paid applies its catalog items to the clinic.
          </p>
        </div>
        <Button asChild>
          <Link href="/admin/quotes/new">
            <Plus aria-hidden /> New quote
          </Link>
        </Button>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <List />
      </Suspense>
    </div>
  );
}

async function List() {
  const admin = await requirePlatformAdmin();
  const rows = await listInvoices(admin);
  if (!rows.length) {
    return <p className="text-muted-foreground">No quotes yet. Start one for a lead or clinic.</p>;
  }
  return (
    <Card className="overflow-x-auto p-0">
      <table className="w-full text-sm">
        <thead className="text-left text-muted-foreground">
          <tr className="border-b">
            <th className="px-4 py-3 font-medium">Number</th>
            <th className="px-4 py-3 font-medium">Bill to</th>
            <th className="px-4 py-3 font-medium">Type</th>
            <th className="px-4 py-3 font-medium">Status</th>
            <th className="px-4 py-3 font-medium">Date</th>
            <th className="px-4 py-3 text-right font-medium">Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-b last:border-0 hover:bg-muted/40">
              <td className="px-4 py-3 font-medium">
                <Link href={`/admin/quotes/${row.id}`} className="underline-offset-4 hover:underline">
                  {row.invoice_no}
                </Link>
              </td>
              <td className="px-4 py-3">{row.bill_to_name}</td>
              <td className="px-4 py-3 capitalize">{row.kind}</td>
              <td className="px-4 py-3">
                <Badge variant={STATUS_VARIANT[row.status]} className="capitalize">
                  {row.status}
                </Badge>
              </td>
              <td className="px-4 py-3 tabular-nums">{formatManilaDate(row.created_at)}</td>
              <td className="px-4 py-3 text-right tabular-nums">{formatPeso(row.total_php)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
