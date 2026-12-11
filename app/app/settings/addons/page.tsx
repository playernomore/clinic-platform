import { Suspense } from "react";
import type { Metadata } from "next";
import { CheckCircle2, Clock, MessageSquareText, TriangleAlert } from "lucide-react";

import { UpgradeModal } from "@/components/upgrades/upgrade-modal";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ADDON_UPGRADES, SERVICE_UPGRADES, formatLimit, hasStaffChat, hasTemplates, type UpgradeItem } from "@/lib/plans";
import { requireStaffContext, type StaffContext } from "@/lib/staff/context";
import { SMS_REASON_LABEL, smsCreditState } from "@/lib/notify/sms-credits-rules";
import { getClinicUpgradeState, getSmsLedger, type ClinicUpgradeState } from "@/lib/upgrades/clinic";
import type { SmsCreditLedgerRow } from "@/types/database";
import { formatGigabytes } from "@/lib/utils";
import { addonPriceLabel, getAddonList } from "@/lib/prices";

export const metadata: Metadata = { title: "Add-ons & services" };

export default function AddonsPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Add-ons & services</h1>
        <p className="mt-1 text-muted-foreground">
          Add features to your package month to month, top up SMS credits, or let our team set things up for you.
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
  const [state, ledger, addonList] = await Promise.all([getClinicUpgradeState(ctx), getSmsLedger(ctx), getAddonList()]);
  const listed = new Map([...addonList.care, ...addonList.all].map((row) => [row.code, row]));
  const priceOf = (code: string) => {
    const row = listed.get(code);
    return row ? { php: row.price, label: addonPriceLabel(row).replace(/^\+/, "") } : undefined;
  };
  const owner = ctx.role === "owner";
  const requested = new Set(state.openRequests.map((row) => row.code));

  return (
    <>
      {!owner && (
        <p className="rounded-lg border bg-muted/50 p-3 text-sm">Only the clinic owner can request add-ons and services.</p>
      )}
      {owner && (
        <SmsCreditsCard balance={ctx.clinic.sms_credits_balance} ledger={ledger} requested={requested.has("addon_sms_500")} />
      )}
      <Card>
        <CardHeader>
          <CardTitle>Software add-ons</CardTitle>
          <CardDescription>Billed monthly on top of your package, except SMS credits (prepaid, never expire).</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {ADDON_UPGRADES.filter((item) => !(owner && item.code === "addon_sms_500")).map((item) => {
            const current = status(item, ctx, state);
            const isFlagOn = current.on && !item.stackable;
            return (
              <div key={item.code} className="flex flex-col gap-3 rounded-xl border p-4">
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
                  <UpgradeModal
                    code={item.code}
                    price={priceOf(item.code)}
                    canRequest={owner}
                    requested={requested.has(item.code)}
                    variant={item.stackable && current.on ? "outline" : "default"}
                    label={item.code === "addon_sms_500" ? `Top up 500 credits (₱${(priceOf("addon_sms_500")?.php ?? 500).toLocaleString("en-PH")})` : item.stackable && current.on ? "Add more" : undefined}
                  />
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
    </>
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
function SmsCreditsCard({
  balance,
  ledger,
  requested,
}: {
  balance: number;
  ledger: SmsCreditLedgerRow[];
  requested: boolean;
}) {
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
          <UpgradeModal code="addon_sms_500" canRequest requested={requested} label="Top up 500 credits (₱500)" />
          {requested && (
            <span className="flex items-center gap-1.5 text-sm text-amber-700">
              <Clock className="size-4" aria-hidden /> Top-up requested, waiting for payment confirmation
            </span>
          )}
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
