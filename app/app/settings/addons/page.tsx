import { Suspense } from "react";
import type { Metadata } from "next";
import { CheckCircle2, Clock, MessageSquareText, TriangleAlert, XCircle } from "lucide-react";

import { UpgradeModal } from "@/components/upgrades/upgrade-modal";
import { AddToCartButton, AddonCartProvider, CartSummary, type CartItemInfo } from "@/components/upgrades/addon-cart";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ADDON_UPGRADES, PRICE_LIST_CODE, SERVICE_UPGRADES, formatLimit, hasStaffChat, hasTemplates, hasVideoConsult, type UpgradeItem } from "@/lib/plans";
import { requireStaffContext, type StaffContext } from "@/lib/staff/context";
import { SMS_REASON_LABEL, smsCreditState } from "@/lib/notify/sms-credits-rules";
import { getClinicUpgradeState, getSmsLedger, type ClinicUpgradeState } from "@/lib/upgrades/clinic";
import type { SmsCreditLedgerRow } from "@/types/database";
import { formatGigabytes } from "@/lib/utils";
import { addonPriceLabel, getAddonList } from "@/lib/prices";
import { syncClinicPayments } from "@/lib/subscription/core-sync";
import { formatManilaDay, formatPhp } from "@/lib/subscription/rules";
import { listAddonOrders, type OrderWithLines } from "@/lib/upgrades/cart";
import { cardCheckoutReady, confirmReturningCheckout, recoverPaidCardOrders } from "@/lib/upgrades/card-checkout";
import { cartPriceNote } from "@/lib/upgrades/cart-rules";

export const metadata: Metadata = { title: "Add-ons" };

export default function AddonsPage({ searchParams }: PageProps<"/app/settings/addons">) {
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Add-ons</h1>
        <p className="mt-1 text-muted-foreground">
          Extra features on top of your package. Put what you need in your cart and pay once by card: they switch on
          right away.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading add-ons…</p>}>
        <Addons searchParams={searchParams} />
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
    case "addon_video_consult":
      return hasVideoConsult(clinic)
        ? { on: true, text: clinic.has_video_consult ? "On" : `Included in Package ${clinic.plan_tier}` }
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

async function Addons({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [ctx, query] = await Promise.all([requireStaffContext(), searchParams]);
  const owner = ctx.role === "owner";
  const live = owner && ctx.mode !== "demo";
  // Back from PayMongo: confirm the card payment now rather than wait for the webhook (034).
  const paidId = typeof query.paid === "string" && /^[0-9a-f-]{36}$/i.test(query.paid) ? query.paid : null;
  if (live && paidId) await confirmReturningCheckout(ctx.clinic.id, paidId).catch(() => undefined);
  // A card payment that was made but never switched on (missed webhook, closed tab) is applied now.
  if (live) await recoverPaidCardOrders(ctx.clinic.id);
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
  // A GCash/bank proof sent before card-only still waits for review; an unfinished card checkout never blocks.
  const waitingOrder = orders.find((order) => order.status === "pending" && order.method !== "online");
  const rows = ADDON_UPGRADES.filter((item) => !(owner && item.code === "addon_sms_500")).map((item) => ({
    item,
    current: status(item, ctx, state),
  }));
  // On now (or included in the package) vs. what can still be added; extra seats/branches/storage can be both.
  const active = rows.filter(({ item, current }) => current.on && item.code !== "addon_sms_500");
  const available = rows.filter(({ item, current }) => !(current.on && !item.stackable));
  const shownOrders = orders.filter((order) => order.status !== "cancelled");
  const cartItems: CartItemInfo[] = ADDON_UPGRADES.map((item) => ({
    code: item.code,
    name: item.name,
    unitPhp: priceOf(item.code)?.php ?? item.pricePhp,
    stackable: item.stackable,
    priceNote: cartPriceNote(item.code),
  }));

  return (
    <AddonCartProvider clinicId={ctx.clinic.id} items={cartItems} enabled={live && !waitingOrder} cardReady={cardCheckoutReady()}>
      {!owner && (
        <p className="rounded-lg border bg-muted/50 p-3 text-sm">Only the clinic owner can buy add-ons and services.</p>
      )}
      {owner && ctx.mode === "demo" && (
        <p className="rounded-lg border bg-muted/50 p-3 text-sm">This is the demo, so buying add-ons is switched off here.</p>
      )}
      {paidId && shownOrders.some((o) => o.id === paidId && o.status === "paid") && (
        <p role="status" className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
          <CheckCircle2 className="size-4 shrink-0" aria-hidden /> Payment received. Your add-ons are on.
        </p>
      )}
      {typeof query.cancelled === "string" && (
        <p role="status" className="rounded-lg border bg-muted/40 p-3 text-sm">Payment cancelled. Nothing was charged.</p>
      )}
      {owner && live && <HowItWorks />}
      <CartSummary items={cartItems} />
      {waitingOrder && (
        <p className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <Clock className="size-4 shrink-0" aria-hidden />
          We are checking your earlier payment of {formatPhp(Number(waitingOrder.amount_php))}. You can add more once it
          is done.
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Your add-ons</CardTitle>
          <CardDescription>What your clinic has on top of Package {ctx.clinic.plan_tier} right now.</CardDescription>
        </CardHeader>
        <CardContent>
          {active.length > 0 ? (
            <ul className="divide-y">
              {active.map(({ item, current }) => (
                <li key={item.code} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <span className="flex items-center gap-2 font-medium">
                    <CheckCircle2 className="size-4 text-emerald-600" aria-hidden /> {item.name}
                  </span>
                  <span className="text-muted-foreground">{current.text}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No add-ons yet. Your package features are all on.</p>
          )}
        </CardContent>
      </Card>

      {available.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Add more</CardTitle>
            <CardDescription>Pay the first month now by card; after that they are billed with your package each month.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            {available.map(({ item, current }) => (
              <div key={item.code} id={item.code} className="flex scroll-mt-24 flex-col gap-3 rounded-xl border p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold">{item.name}</p>
                  <Badge variant="outline" className="shrink-0">
                    {priceOf(item.code)?.label ?? item.priceLabel}
                  </Badge>
                </div>
                <p className="flex-1 text-sm text-muted-foreground">{item.effect}</p>
                {item.stackable && current.on && <p className="text-sm">You have: {current.text}</p>}
                {requested.has(item.code) && (
                  <p className="flex items-center gap-1.5 text-sm text-amber-700">
                    <Clock className="size-4" aria-hidden /> Requested, waiting for payment confirmation
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <AddToCartButton code={item.code} label={item.stackable && current.on ? "Add one more" : "Add to cart"} />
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
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {owner && <SmsCreditsCard balance={ctx.clinic.sms_credits_balance} ledger={ledger} />}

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

      {shownOrders.length > 0 && <OrdersCard orders={shownOrders} />}
    </AddonCartProvider>
  );
}

/** The three steps of buying add-ons by card (034), so the cart is not a surprise. */
function HowItWorks() {
  const steps = ["Add what you need to your cart", "Tap Checkout and pay by card", "Your add-ons switch on right away"];
  return (
    <ol className="grid gap-2 sm:grid-cols-3">
      {steps.map((text, i) => (
        <li key={text} className="flex items-center gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-foreground text-xs font-semibold text-background">
            {i + 1}
          </span>
          {text}
        </li>
      ))}
    </ol>
  );
}

/** 032: the owner's add-on payments: waiting, switched on, or refused (with the reason). */
function OrdersCard({ orders }: { orders: OrderWithLines[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Payment history</CardTitle>
        <CardDescription>Your last add-on payments. One payment can cover several add-ons.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {orders.map((order) => (
          <div key={order.id} className="rounded-lg border p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">
                {formatPhp(Number(order.amount_php))} {order.method === "online" ? "by card" : "sent"} {formatManilaDay(order.created_at)}
              </p>
              {order.status === "pending" && order.method === "online" ? (
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  <Clock className="size-4" aria-hidden /> Card payment not finished
                </span>
              ) : order.status === "pending" ? (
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
