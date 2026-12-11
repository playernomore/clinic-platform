import { Suspense } from "react";
import type { Metadata } from "next";
import { Pill, Printer } from "lucide-react";

import { DispensaryCheckout } from "@/components/dispensary/checkout";
import { ReceiveStockForm, StockTable } from "@/components/dispensary/stock";
import { UpgradeModal } from "@/components/upgrades/upgrade-modal";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isClinician } from "@/lib/consult/notes";
import { getDispensary, hasDispensary, vatRegistered } from "@/lib/dispensary/data";
import { DISCOUNT_LABEL, cartFromPrescription, expiryState, manilaToday, stockByMedicine, type CartLine } from "@/lib/dispensary/rules";
import { formatManilaDate, formatManilaTime } from "@/lib/format";
import { isUuid } from "@/lib/records/rules";
import { requireStaffContext, type StaffContext } from "@/lib/staff/context";
import { getPatientChart, getRecord } from "@/lib/staff/data";
import { currentTime } from "@/lib/time";
import { getClinicUpgradeState } from "@/lib/upgrades/clinic";
import { upgradePrice } from "@/lib/prices";

export const metadata: Metadata = { title: "Dispensary" };

const peso = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" });

export default function DispensaryPage({ searchParams }: PageProps<"/app/dispensary">) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Dispensary</h1>
        <p className="text-muted-foreground">Medicine stock (first expiry, first out), checkout and charge slips.</p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading stock…</p>}>
        <Dispensary searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

/** "Send e-Rx to dispensary": the prescription's patient and the medicines it names that are in stock. */
async function prescriptionPrefill(ctx: StaffContext, rxId: string | undefined, stock: ReturnType<typeof stockByMedicine>, now: Date) {
  if (!rxId || !isUuid(rxId) || !isClinician(ctx.role)) return null;
  const record = await getRecord(ctx, rxId, now);
  if (!record || record.record_type !== "prescription" || !record.clinical_notes) return null;
  const chart = await getPatientChart(ctx, record.patient_id, now);
  if (!chart) return null;
  return {
    cart: cartFromPrescription(record.clinical_notes, stock),
    patient: { id: chart.patient.id, name: chart.patient.full_name, seniorPwdId: chart.patient.senior_pwd_id },
    appointmentId: record.appointment_id,
  };
}

async function Dispensary({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [ctx, query] = await Promise.all([requireStaffContext(), searchParams]);
  const now = currentTime();

  if (!hasDispensary(ctx)) {
    const requested =
      ctx.role === "owner" && (await getClinicUpgradeState(ctx)).openRequests.some((row) => row.code === "addon_dispensary");
    return (
      <Card>
        <CardContent className="flex flex-col items-start gap-3 pt-6 text-sm">
          <Pill className="size-8 text-muted-foreground" aria-hidden />
          <p className="max-w-prose text-muted-foreground">
            Sell medicines at the clinic with batch and expiry tracking, automatic first-expiry-first-out, loose
            tablets from opened boxes, the Senior Citizen / PWD discount and a privacy-safe charge slip. Doctors can send a
            prescription straight to the dispensary.
          </p>
          {ctx.role === "owner" ? (
            <UpgradeModal code="addon_dispensary" price={await upgradePrice("addon_dispensary")} canRequest requested={requested} label={requested ? "Requested" : "Add the Dispensary"} />
          ) : (
            <p>Ask the clinic owner to add the In-Clinic Dispensary.</p>
          )}
        </CardContent>
      </Card>
    );
  }

  const today = manilaToday(now);
  const { batches, sales } = await getDispensary(ctx, now);
  const stock = stockByMedicine(batches, today);
  const prefill = await prescriptionPrefill(ctx, typeof query.rx === "string" ? query.rx : undefined, stock, now);
  const expiring = batches.filter((b) => expiryState(b.expiry_date, today) !== "ok" && b.boxes_in_stock * b.tablets_per_box + b.loose_tablets > 0);
  const initialCart: CartLine[] = prefill?.cart ?? [];

  return (
    <div className="grid gap-6 lg:grid-cols-[2fr_3fr]">
      <div className="min-w-0 space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Checkout</CardTitle>
            <CardDescription>
              {prefill
                ? `From the prescription: ${initialCart.length ? `${initialCart.length} medicine${initialCart.length === 1 ? "" : "s"} in stock.` : "none of its medicines are in stock."}`
                : "Pick medicines; tablets come from the batch that expires first."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DispensaryCheckout
              batches={batches}
              today={today}
              vatRegistered={vatRegistered(ctx)}
              initialCart={initialCart}
              patient={prefill?.patient ?? null}
              appointmentId={prefill?.appointmentId ?? null}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Recent sales</CardTitle>
          </CardHeader>
          <CardContent>
            {sales.length ? (
              <ul className="divide-y text-sm">
                {sales.map((sale) => (
                  <li key={sale.id} className="flex items-center justify-between gap-2 py-2">
                    <span>
                      <span className="font-medium">#{sale.sale_number ?? "—"}</span>{" "}
                      <span className="text-muted-foreground">
                        {formatManilaDate(sale.created_at)} {formatManilaTime(sale.created_at)}
                        {sale.discount_type !== "none" ? ` · ${DISCOUNT_LABEL[sale.discount_type].split(" (")[0]}` : ""}
                      </span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="tabular-nums">{peso.format(Number(sale.total_payable))}</span>
                      <a href={`/api/dispensary/sales/${sale.id}/slip`} target="_blank" rel="noopener" aria-label={`Charge slip for sale ${sale.sale_number ?? ""}`}>
                        <Printer className="size-4" aria-hidden />
                      </a>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No sales yet.</p>
            )}
          </CardContent>
        </Card>
      </div>
      <div className="min-w-0 space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Stock</CardTitle>
            <CardDescription>
              {expiring.length
                ? `${expiring.length} batch${expiring.length === 1 ? "" : "es"} expired or expiring within 60 days (red / amber).`
                : "Nothing expires in the next 60 days."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <StockTable batches={batches} today={today} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Receive stock</CardTitle>
          </CardHeader>
          <CardContent>
            <ReceiveStockForm />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
