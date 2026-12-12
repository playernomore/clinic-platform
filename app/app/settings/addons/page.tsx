import { Suspense } from "react";
import type { Metadata } from "next";
import { CheckCircle2, Clock, MessageSquareText, TriangleAlert, XCircle } from "lucide-react";

import { UpgradeModal } from "@/components/upgrades/upgrade-modal";
import { AddToCartButton, AddonCartProvider, type CartItemInfo } from "@/components/upgrades/addon-cart";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ADDON_UPGRADES, PRICE_LIST_CODE, SERVICE_UPGRADES, formatLimit, hasStaffChat, hasTemplates, type UpgradeItem } from "@/lib/plans";
import { requireStaffContext, type StaffContext } from "@/lib/staff/context";
import { SMS_REASON_LABEL, smsCreditState } from "@/lib/notify/sms-credits-rules";
import { getClinicUpgradeState, getSmsLedger, type ClinicUpgradeState } from "@/lib/upgrades/clinic";
import type { SmsCreditLedgerRow } from "@/types/database";
import { formatGigabytes } from "@/lib/utils";
import { addonPriceLabel, getAddonList } from "@/lib/prices";
import { syncClinicPayments } from "@/lib/subscription/core-sync";
import { formatManilaDay, formatPhp } from "@/lib/subscription/rules";
import { listAddonOrders, type OrderWithLines } from "@/lib/upgrades/cart";
import { cartPriceNote } from "@/lib/upgrades/cart-rules";

export const metadata: Metadata = { title: "Add-ons & services" };

export default function AddonsPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Add-ons & services</h1>
        <p className="mt-1 text-muted-foreground">
          Add features to your package month to month or top up SMS credits: put them in your cart and pay once. Our
          team can also set things up for you.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading add-ons…</p>}>
        <Addons />
      </Suspense>
    </div>
  );
}

/** What the clinic has now for each add-on, in words. */
function status(item: UpgradeItem, ctx: StaffContext, state: ClinicUpgradeState): { on: boolean; text: string } {
  const qty = state.addons.find((row) => row.code === item.code)?.quantity ?? 0;
  const clinic = ctx.clinic;
  switch (item.code) {
    case "addon_dispensary":
      return { on: clinic.has_dispensary, text: clinic.has_dispensary ? "On" : "Off" };
    case "addon_custom_templates":
      return hasTemplates(clinic)
        ? { on: true, text: clinic.has_custom_templates ? "On" : `Included in Package ${clinic.plan_tier}` }
        : { on: false, text: "Off" };
    case "addon_staff_chat":
      return hasStaffChat(clinic)
        ? { on: true, text: clinic.has_staff_chat ? "On" : `Included in Package ${clinic.plan_tier}` }
        : { on: false, text: "Off" };
    case "addon_audit_logs":
      return { on: clinic.has_audit_logs, text: clinic.has_audit_logs ? "On" : "Off" };
    case "addon_reports":
      return { on: clinic.reports_addon_enabled, text: clinic.reports_addon_enabled ? "On" : "Off" };
    case "addon_billing":
      return { on: clinic.billing_addon_enabled, text: clinic.billing_addon_enabled ? "On" : "Off" };
    case "addon_sms_500":
      return { on: clinic.sms_credits_balance > 0, text: `${clinic.sms_credits_balance.toLocaleString("en-PH")} credits left` };
    case "addon_extra_doctor":
      return { on: qty > 0, text: `${formatLimit(clinic.max_doctors)} doctor seat${clinic.max_doctors === 1 ? "" : "s"}${qty ? ` (${qty} extra)` : ""}` };
    case "addon_extra_branch":
      return { on: qty > 0, text: `${formatLimit(clinic.max_branches)} branch${clinic.max_branches === 1 ? "" : "es"}${qty ? ` (${qty} extra)` : ""}` };
    case "addon_storage_25gb":
      return { on: qty > 0, text: `${formatGigabytes(clinic.storage_quota_bytes)} storage${qty ? ` (${qty} × 25 GB extra)` : ""}` };
    default:
      return { on: false, text: "" };
  }
}

async function Addons() {
  const ctx = await requireStaffContext();
  const owner = ctx.role === "owner";
  const live = owner && ctx.mode !== "demo";
  // A payment approved or refused in VELTY Admin since the last visit is applied first (032).
  if (live) await syncClinicPayments(ctx.clinic.id);
  const [state, ledger, addonList, orders] = await Promise.all([
    getClinicUpgradeState(ctx),
    getSmsLedger(ctx),
    getAddonList(),
    live ? listAddonOrders(ctx.clinic.id, 5) : Promise.resolve([] as OrderWithLines[]),
  ]);
  const listed = new Map([...addonList.care, ...addonList.all].map((row) => [row.code, row]));
  const priceOf = (code: UpgradeItem["code"]) => {
    const row = listed.get(code) ?? listed.get(PRICE_LIST_CODE[code] ?? "");
    return row ? { php: row.price, label: addonPriceLabel(row).replace(/^\+/, "") } : undefined;
  };
  const requested = new Set(state.openRequests.map((row) => row.code));
  const waitingOrder = orders.find((order) => order.status === "pending");
  const cartItems: CartItemInfo[] = ADDON_UPGRADES.map((item) => ({
    code: item.code,
    name: item.name,
    unitPhp: priceOf(item.code)?.php ?? item.pricePhp,
    stackable: item.stackable,
    priceNote: cartPriceNote(item.code),
  }));

  return (
    <AddonCartProvider clinicId={ctx.clinic.id} items={cartItems} enabled={live && !waitingOrder}>
      {!owner && (
        <p className="rounded-lg border bg-muted/50 p-3 text-sm">Only the clinic owner can buy add-ons and services.</p>
      )}
      {owner && ctx.mode === "demo" && (
        <p className="rounded-lg border bg-muted/50 p-3 text-sm">This is the demo, so buying add-ons is switched off here.</p>
      )}
      {orders.length > 0 && <OrdersCard orders={orders} />}
      {owner && (
        <SmsCreditsCard balance={ctx.clinic.sms_credits_balance} ledger={ledger} />
      )}
      <Card>
        <CardHeader>
          <CardTitle>Software add-ons</CardTitle>
          <CardDescription>
            Billed monthly on top of your package, except SMS credits (prepaid, never expire). Add several to your cart
            and pay for all of them at once.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {ADDON_UPGRADES.filter((item) => !(owner && item.code === "addon_sms_500")).map((item) => {
            const current = status(item, ctx, state);
            const isFlagOn = current.on && !item.stackable;
            return (
              <div key={item.code} id={item.code} className="flex scroll-mt-24 flex-col gap-3 rounded-xl border p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold">{item.name}</p>
                  <Badge variant="outline" className="shrink-0">
                    {priceOf(item.code)?.label ?? item.priceLabel}
                  </Badge>
                </div>
                <p className="flex-1 text-sm text-muted-foreground">{item.effect}</p>
                <p className="flex items-center gap-1.5 text-sm">
                  {current.on && <CheckCircle2 className="size-4 text-emerald-600" aria-hidden />}
                  {current.text}
                </p>
                {requested.has(item.code) && (
                  <p className="flex items-center gap-1.5 text-sm text-amber-700">
                    <Clock className="size-4" aria-hidden /> Requested, waiting for payment confirmation
                  </p>
                )}
                {!isFlagOn && (
                  <div className="flex flex-wrap gap-2">
                    <AddToCartButton code={item.code} label={item.stackable && current.on ? "Add more to cart" : "Add to cart"} />
                    {!live && (
                      <UpgradeModal
                        code={item.code}
                        price={priceOf(item.code)}
                        canRequest={owner}
                        requested={requested.has(item.code)}
                        variant={item.stackable && current.on ? "outline" : "default"}
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Done-For-You setup</CardTitle>
          <CardDescription>One-time services by the VELTY Solutions team. Not a monthly charge.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {SERVICE_UPGRADES.map((item) => (
            <div key={item.code} className="flex flex-col gap-3 rounded-xl border p-4">
              <div className="flex items-start justify-between gap-2">
                <p className="font-semibold">{item.name}</p>
                <Badge variant="outline" className="shrink-0">
                  {priceOf(item.code)?.label ?? item.priceLabel}
                </Badge>
              </div>
              <p className="flex-1 text-sm text-muted-foreground">{item.effect}</p>
              {requested.has(item.code) && (
                <p className="flex items-center gap-1.5 text-sm text-amber-700">
                  <Clock className="size-4" aria-hidden /> Requested
                </p>
              )}
              <UpgradeModal code={item.code} price={priceOf(item.code)} canRequest={owner} requested={requested.has(item.code)} variant="outline" />
            </div>
          ))}
        </CardContent>
      </Card>
    </AddonCartProvider>
  );
}

/** 032: the owner's add-on payments: waiting, switched on, or refused (with the reason). */
function OrdersCard({ orders }: { orders: OrderWithLines[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Your add-on payments</CardTitle>
        <CardDescription>One payment can cover several add-ons. We switch them on once VELTY checks the payment.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {orders.map((order) => (
          <div key={order.id} className="rounded-lg border p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">
                {formatPhp(Number(order.amount_php))} sent {formatManilaDay(order.created_at)}
              </p>
              {order.status === "pending" ? (
                <span className="flex items-center gap-1.5 text-amber-700">
                  <Clock className="size-4" aria-hidden /> Being checked
                </span>
              ) : order.status === "paid" ? (
                <span className="flex items-center gap-1.5 text-emerald-700">
                  <CheckCircle2 className="size-4" aria-hidden /> Paid, add-ons on
                </span>
              ) : (
                <span className="flex items-center gap-1.5 text-red-700">
                  <XCircle className="size-4" aria-hidden /> Not accepted
                </span>
              )}
            </div>
            <p className="mt-1 text-muted-foreground">
              {order.lines.map((line) => `${line.name}${line.quantity > 1 ? ` × ${line.quantity}` : ""}`).join(", ")}
            </p>
            {order.status === "rejected" && order.rejection_reason && (
              <p className="mt-1 text-red-700">Reason: {order.rejection_reason}</p>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

const DATE = new Intl.DateTimeFormat("en-PH", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Manila",
});

/** 019: balance, low-balance warning, top-up and the credit history. Owners only. */
function SmsCreditsCard({ balance, ledger }: { balance: number; ledger: SmsCreditLedgerRow[] }) {
  const level = smsCreditState(balance);
  return (
    <Card id="sms-credits">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          <MessageSquareText className="size-5" aria-hidden /> SMS credits
          <Badge variant={level === "ok" ? "default" : level === "low" ? "secondary" : "outline"} className="tabular-nums">
            {balance.toLocaleString("en-PH")} left
          </Badge>
        </CardTitle>
        <CardDescription>
          One credit per SMS booking confirmation or day-before reminder (160 characters). Credits never expire. A text the
          network rejects is refunded automatically. Email confirmations are always free.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {level !== "ok" && (
          <p className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            {level === "none"
              ? "No SMS credits: patients get email only (when they give one). Top up to turn SMS back on."
              : "Running low. When credits run out, SMS confirmations and reminders stop until you top up."}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <AddToCartButton code="addon_sms_500" label="Add 500 credits to cart (₱500)" />
        </div>
        {ledger.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">SMS credit history</caption>
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3 font-medium">When</th>
                  <th className="py-2 pr-3 font-medium">What</th>
                  <th className="py-2 pr-3 text-right font-medium">Credits</th>
                  <th className="py-2 text-right font-medium">Balance</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((row) => (
                  <tr key={row.id} className="border-t">
                    <td className="py-2 pr-3 whitespace-nowrap">{DATE.format(new Date(row.created_at))}</td>
                    <td className="py-2 pr-3">
                      {SMS_REASON_LABEL[row.reason] ?? row.reason}
                      {row.reason === "adjustment" && row.note && (
                        <span className="block text-xs text-muted-foreground">{row.note}</span>
                      )}
                    </td>
                    <td className={`py-2 pr-3 text-right tabular-nums ${row.delta > 0 ? "text-emerald-700" : ""}`}>
                      {row.delta > 0 ? `+${row.delta}` : row.delta}
                    </td>
                    <td className="py-2 text-right tabular-nums">{row.balance_after.toLocaleString("en-PH")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No SMS credit activity yet.</p>
        )}
      </CardContent>
    </Card>
  );
}
