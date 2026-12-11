import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2 } from "lucide-react";

import { AccessBadge, ErpNotConnected } from "@/components/admin/erp";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { ERP_APP_URL, ERP_PLANS, getErpBusiness } from "@/lib/erp/data";
import { formatManilaDate } from "@/lib/format";
import { formatPeso } from "@/lib/utils";
import { erpAction } from "../actions";

export const metadata: Metadata = { title: "Business · VELTY ERP · VELTY Solutions Control Panel" };

export default function AdminErpBusinessPage({ params, searchParams }: PageProps<"/admin/erp/[companyId]">) {
  return (
    <div className="space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href="/admin/erp"><ArrowLeft aria-hidden /> All businesses</Link>
      </Button>
      <Suspense fallback={<p className="text-muted-foreground">Loading business…</p>}>
        <Detail params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Detail({
  params,
  searchParams,
}: {
  params: Promise<{ companyId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const admin = await requirePlatformAdmin();
  const [{ companyId }, query] = await Promise.all([params, searchParams]);
  const result = await getErpBusiness(admin, companyId);
  if (!result.ok) return <ErpNotConnected message={result.message} />;
  if (!result.data) notFound();
  const { business: b, payments, events } = result.data;
  const plan = ERP_PLANS[b.plan];
  const act = erpAction.bind(null, b.id);
  const ok = typeof query.ok === "string" ? query.ok : null;
  const error = typeof query.error === "string" ? query.error : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold tracking-tight">{b.name}</h1>
        <AccessBadge business={b} />
      </div>
      {ok && <p role="status" className="flex items-center gap-2 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-800"><CheckCircle2 className="size-4" aria-hidden />{ok}</p>}
      {error && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</p>}

      <Card>
        <CardHeader><CardTitle className="text-base">Account</CardTitle></CardHeader>
        <CardContent>
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <Item label="Owner" value={[b.ownerName, b.ownerEmail].filter(Boolean).join(" · ") || "—"} />
            <Item label="Plan" value={`${plan?.name ?? b.plan}: up to ${plan?.users ?? "?"} users, ${formatPeso(plan?.monthlyPhp ?? 0)}/mo`} />
            <Item label="Users" value={String(b.members)} />
            <Item label="Trial ends" value={b.trialEndsAt ? formatManilaDate(b.trialEndsAt) : "—"} />
            <Item label="Paid until" value={b.paidUntil ? `${formatManilaDate(b.paidUntil)}${b.billingCycle ? ` (${b.billingCycle})` : ""}` : "—"} />
            <Item label="Items · Orders" value={`${b.items} · ${b.orders}`} />
            <Item label="Customer sign-up page" value={b.slug ? `${ERP_APP_URL.replace("https://", "")}/#/join/${b.slug}` : "—"} />
            <Item label="Started" value={formatManilaDate(b.createdAt)} />
            <Item label="Last order change" value={b.lastActivity ? formatManilaDate(b.lastActivity) : "—"} />
          </dl>
        </CardContent>
      </Card>

      {b.legacy ? (
        <Card><CardContent className="text-sm text-muted-foreground">This is the database&apos;s original business. It is never billed or limited.</CardContent></Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Record a payment</CardTitle>
              <CardDescription>The paid period starts today, or the day after the current one ends. Leave the amount empty for the list price. Gives an acknowledgement receipt number (VE-…), not a BIR official receipt.</CardDescription>
            </CardHeader>
            <CardContent>
              <form action={act} className="grid gap-3 sm:grid-cols-3">
                <input type="hidden" name="action" value="record_payment" />
                <input type="hidden" name="plan" value={b.plan} />
                <Field label="Cycle" id="cycle"><NativeSelect id="cycle" name="cycle" defaultValue={b.billingCycle ?? "monthly"}><option value="monthly">Monthly</option><option value="annual">Annual (12 months)</option></NativeSelect></Field>
                <Field label="Months (monthly)" id="months"><Input id="months" name="months" type="number" min={1} max={12} defaultValue={1} /></Field>
                <Field label="Amount received (₱)" id="amount"><Input id="amount" name="amount" inputMode="decimal" placeholder={String(plan?.monthlyPhp ?? "")} /></Field>
                <Field label="Method" id="method"><NativeSelect id="method" name="method" defaultValue="bank"><option value="bank">Bank transfer</option><option value="gcash">GCash</option><option value="maya">Maya</option><option value="cash">Cash</option><option value="check">Check</option></NativeSelect></Field>
                <Field label="Reference" id="reference"><Input id="reference" name="reference" maxLength={80} /></Field>
                <div className="flex items-end"><Button type="submit">Record payment</Button></div>
              </form>
            </CardContent>
          </Card>

          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardHeader><CardTitle className="text-base">Extend the trial</CardTitle></CardHeader>
              <CardContent>
                <form action={act} className="flex items-end gap-2">
                  <input type="hidden" name="action" value="extend_trial" />
                  <Field label="Days" id="days"><Input id="days" name="days" type="number" min={1} max={30} defaultValue={7} className="w-24" /></Field>
                  <Button type="submit" variant="outline">Extend</Button>
                </form>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle className="text-base">Change plan</CardTitle></CardHeader>
              <CardContent>
                <form action={act} className="flex items-end gap-2">
                  <input type="hidden" name="action" value="plan" />
                  <Field label="Plan" id="plan"><NativeSelect id="plan" name="plan" defaultValue={b.plan}>{Object.entries(ERP_PLANS).map(([k, p]) => <option key={k} value={k}>{p.name} ({p.users} users)</option>)}</NativeSelect></Field>
                  <Button type="submit" variant="outline">Save</Button>
                </form>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{b.access === "suspended" ? "Reactivate" : "Make read-only"}</CardTitle>
                <CardDescription>{b.access === "suspended" ? "Turns changes back on with no end date, until you record a payment." : "They can still sign in, view and download, but not change anything."}</CardDescription>
              </CardHeader>
              <CardContent>
                {b.access === "suspended" || b.status === "suspended" ? (
                  <form action={act}><input type="hidden" name="action" value="reactivate" /><Button type="submit" variant="outline">Reactivate</Button></form>
                ) : (
                  <form action={act} className="flex items-end gap-2">
                    <input type="hidden" name="action" value="suspend" />
                    <input type="hidden" name="slug" value={b.slug ?? ""} />
                    <Field label={`Type “${b.slug}”`} id="confirm"><Input id="confirm" name="confirm" autoComplete="off" /></Field>
                    <Button type="submit" variant="destructive">Read-only</Button>
                  </form>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}

      <Card>
        <CardHeader><CardTitle className="text-base">Payments</CardTitle></CardHeader>
        <CardContent>
          {payments.length === 0 ? <p className="text-sm text-muted-foreground">No payments recorded yet.</p> : (
            <ul className="divide-y text-sm">
              {payments.map((p) => (
                <li key={p.receipt_no} className="flex flex-wrap justify-between gap-2 py-2">
                  <span><span className="font-medium">{p.receipt_no}</span> · {formatPeso(Number(p.amount))} · {p.billing_cycle}, {p.months} mo · {p.method}{p.reference && ` ${p.reference}`}</span>
                  <span className="text-muted-foreground">{formatManilaDate(p.paid_from)} to {formatManilaDate(p.paid_until)} · by {p.recorded_by}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Log</CardTitle></CardHeader>
        <CardContent>
          {events.length === 0 ? <p className="text-sm text-muted-foreground">Nothing yet.</p> : (
            <ul className="divide-y text-sm">
              {events.map((e, n) => (
                <li key={n} className="flex flex-wrap justify-between gap-2 py-2">
                  <span>{e.action}: {Object.entries(e.detail).map(([k, v]) => `${k} ${String(v)}`).join(", ")}</span>
                  <span className="text-muted-foreground">{formatManilaDate(e.at)} · {e.by_email}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words">{value}</dd>
    </div>
  );
}

function Field({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}
