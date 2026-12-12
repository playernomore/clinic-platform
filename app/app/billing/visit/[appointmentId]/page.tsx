import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Receipt } from "lucide-react";

import { BillForm } from "@/components/billing/bill-form";
import { PayOnline } from "@/components/billing/pay-online";
import { VoidBill } from "@/components/billing/void-bill";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { billsForAppointment, hasBillingAddon } from "@/lib/billing/data";
import { CLAIM_LABEL, methodLabel, peso } from "@/lib/billing/types";
import { formatManilaDate } from "@/lib/format";
import { linksForBill } from "@/lib/payments/online";
import { isUuid } from "@/lib/records/rules";
import { requireStaffContext } from "@/lib/staff/context";
import { getConsult } from "@/lib/staff/data";
import { currentTime } from "@/lib/time";
import type { StaffContext } from "@/lib/staff/context";
import type { BillPaymentLinkRow, VisitBillRow } from "@/types/database";

export const metadata: Metadata = { title: "Bill visit" };

export default function BillVisitPage({ params }: PageProps<"/app/billing/visit/[appointmentId]">) {
  return (
    <div className="space-y-6">
      <Button asChild variant="ghost" size="sm">
        <Link href="/app/billing">
          <ArrowLeft aria-hidden /> Billing log
        </Link>
      </Button>
      <Suspense fallback={<p className="text-muted-foreground">Loading visit…</p>}>
        <BillVisit params={params} />
      </Suspense>
    </div>
  );
}

async function BillVisit({ params }: { params: Promise<{ appointmentId: string }> }) {
  const [{ appointmentId }, ctx] = await Promise.all([params, requireStaffContext()]);
  if (!isUuid(appointmentId)) notFound();
  const now = currentTime();
  if (!hasBillingAddon(ctx)) {
    return (
      <Card>
        <CardContent className="pt-6 text-sm text-muted-foreground">
          Billing isn&apos;t turned on for this clinic. <Link href="/app/billing" className="underline">See what it does</Link>.
        </CardContent>
      </Card>
    );
  }
  const [visit, bills] = await Promise.all([getConsult(ctx, appointmentId, now), billsForAppointment(ctx, appointmentId, now)]);
  if (!visit) notFound();
  const { appointment, patient } = visit;
  const live = bills.find((b) => !b.voided_at) ?? null;
  const links = live ? await linksForBill(ctx, live.id) : [];
  const voided = bills.filter((b) => b.voided_at);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight sm:text-3xl">
          <Receipt className="size-7" aria-hidden /> Bill visit
        </h1>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-muted-foreground">
          <Link href={`/app/patients/${patient.id}`} className="font-medium text-foreground hover:underline">
            {patient.full_name}
          </Link>
          · {formatManilaDate(appointment.scheduled_at)}
          {appointment.requested_doctor && <> · {appointment.requested_doctor}</>}
          {patient.senior_pwd_id && <Badge variant="secondary">Senior/PWD</Badge>}
          {appointment.hmo_provider && <Badge variant="outline">HMO: {appointment.hmo_provider}</Badge>}
        </p>
      </div>

      {live ? (
        <BillSummary bill={live} ctx={ctx} links={links} />
      ) : !["waiting", "in_consult", "completed"].includes(appointment.status) ? (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            Only visits that are waiting, in consult or done can be billed.
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>New bill</CardTitle>
            <CardDescription>The Senior/PWD discount is worked out for you and checked again when you save.</CardDescription>
          </CardHeader>
          <CardContent>
            <BillForm
              appointmentId={appointment.id}
              hmos={ctx.theme.hmos}
              defaultHmo={appointment.hmo_provider}
              seniorOnFile={patient.senior_pwd_id}
              vatRegistered={ctx.clinic.billing_vat_registered}
            />
          </CardContent>
        </Card>
      )}

      {voided.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Voided bills</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            {voided.map((b) => (
              <p key={b.id}>
                <span className="line-through">{peso(b.gross_php)}</span> · voided {formatManilaDate(b.voided_at!)}: {b.void_reason}
              </p>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function BillSummary({ bill, ctx, links }: { bill: VisitBillRow; ctx: StaffContext; links: BillPaymentLinkRow[] }) {
  const rows: [string, string][] = [
    ["Charges", peso(bill.gross_php)],
    ...(bill.hmo_provider && Number(bill.hmo_covered_php) > 0
      ? ([[`${bill.hmo_provider} covers${bill.hmo_loa_code ? ` (LOA ${bill.hmo_loa_code})` : ""}`, `− ${peso(bill.hmo_covered_php)}`]] as [string, string][])
      : []),
    ...(Number(bill.vat_exempt_php) > 0 ? ([["VAT exemption (12%)", `− ${peso(bill.vat_exempt_php)}`]] as [string, string][]) : []),
    ...(bill.senior_pwd_id
      ? ([[`Senior/PWD discount (20%) · ID ${bill.senior_pwd_id}`, `− ${peso(bill.discount_php)}`]] as [string, string][])
      : []),
    ["Patient pays", peso(bill.patient_due_php)],
    ["Received", `${peso(bill.paid_php)} · ${methodLabel(bill.payment_method)}`],
  ];
  const balance = Number(bill.patient_due_php) - Number(bill.paid_php);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          Billed {bill.or_number && <Badge variant="outline">OR {bill.or_number}</Badge>}
          {bill.hmo_claim_status && <Badge variant="secondary">{CLAIM_LABEL[bill.hmo_claim_status]}</Badge>}
          {balance > 0 && <Badge variant="destructive">{peso(balance)} still due</Badge>}
        </CardTitle>
        <CardDescription>Saved {formatManilaDate(bill.created_at)}. To change it, void it and bill again.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid max-w-md gap-1 text-sm">
          {rows.map(([label, value], i) => (
            <div key={label} className={i === rows.length - 2 ? "flex justify-between border-t pt-1 font-semibold" : "flex justify-between"}>
              <dt>{label}</dt>
              <dd className="tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        {links.some((l) => l.status === "paid") && (
          <ul className="space-y-1 text-sm">
            {links
              .filter((l) => l.status === "paid")
              .map((l) => (
                <li key={l.id} className="text-emerald-700">
                  Paid online {peso(l.paid_php ?? l.amount_php)} on {formatManilaDate(l.paid_at!)}
                  {l.mode === "test" && " (test)"}
                </li>
              ))}
          </ul>
        )}
        {balance > 0 && ctx.clinic.has_online_payments && (
          <PayOnline billId={bill.id} openUrl={links.find((l) => l.status === "open")?.checkout_url ?? null} />
        )}
        <VoidBill billId={bill.id} />
      </CardContent>
    </Card>
  );
}
