import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, CreditCard, ExternalLink, Headset, ShieldCheck } from "lucide-react";

import { ConnectPayMongoForm, DisconnectPayMongo } from "@/components/settings/online-payments-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatManilaDate } from "@/lib/format";
import { PATIENT_METHODS } from "@/lib/payments/clinic-paymongo-methods";
import { onlinePaymentsStatus } from "@/lib/payments/online";
import { requireStaffContext } from "@/lib/staff/context";

export const metadata: Metadata = { title: "Online payments" };

export default function OnlinePaymentsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight sm:text-3xl">
          <CreditCard className="size-7" aria-hidden /> Online payments
        </h1>
        <p className="mt-1 text-muted-foreground">
          Let patients pay their bills online. The money goes straight to your clinic&apos;s own PayMongo account, then to
          your bank. VELTY never holds it.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <OnlinePayments />
      </Suspense>
    </div>
  );
}

const STEPS = [
  {
    title: "Open a PayMongo account",
    body: (
      <>
        Sign up at{" "}
        <a href="https://dashboard.paymongo.com/signup" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">
          dashboard.paymongo.com <ExternalLink className="size-3" aria-hidden />
        </a>
        . PayMongo asks for your DTI or SEC registration, BIR 2303, a valid ID and your bank account. Approval usually takes
        a few working days.
      </>
    ),
  },
  {
    title: "Copy your API keys",
    body: (
      <>
        In PayMongo, open <strong>Developers → API keys</strong>. Start with the <strong>test</strong> keys (pk_test_… and
        sk_test_…) so you can try a payment without real money.
      </>
    ),
  },
  {
    title: "Paste them below and press Connect",
    body: <>VELTY Care checks the keys with PayMongo and sets up the payment notifications (webhook) for you.</>,
  },
  {
    title: "Make a test payment, then go live",
    body: (
      <>
        Open any bill, press <strong>Pay online</strong>, pay with a PayMongo test card, and watch the bill mark itself paid.
        Then come back and paste your <strong>live</strong> keys.
      </>
    ),
  },
];

async function OnlinePayments() {
  const ctx = await requireStaffContext();
  if (ctx.role !== "owner") {
    return (
      <Card>
        <CardContent className="pt-6 text-sm text-muted-foreground">Only the clinic owner can set up online payments.</CardContent>
      </Card>
    );
  }
  const status = await onlinePaymentsStatus(ctx);

  if (!status.addonOn || !status.billingOn) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Online payments add-on</CardTitle>
          <CardDescription>
            ₱490/month, no contract, cancel anytime. It works with the Billing add-on: patients pay the bill you made for
            their visit.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2 text-sm">
          {!status.billingOn && <Badge variant="outline">Needs Billing</Badge>}
          {!status.addonOn && <Badge variant="outline">Needs Online payments</Badge>}
          <Button asChild size="sm" className="ml-auto">
            <Link href="/app/settings/addons#addon_online_payments">Get it in Add-ons</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (!status.serverReady) {
    return (
      <Card>
        <CardContent className="pt-6 text-sm text-muted-foreground">
          {ctx.mode === "demo"
            ? "Online payments can't be connected in the demo."
            : "Online payments are not ready on our side yet. Please contact VELTY support."}
        </CardContent>
      </Card>
    );
  }

  const account = status.account;
  const methodNames = (ids: string[]) => PATIENT_METHODS.filter((m) => ids.includes(m.id)).map((m) => m.label).join(", ");

  return (
    <>
      {account && (
        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2">
              <CheckCircle2 className="size-5 text-emerald-600" aria-hidden /> PayMongo connected
              {account.mode === "live" ? <Badge>Live</Badge> : <Badge variant="secondary">Test mode</Badge>}
            </CardTitle>
            <CardDescription>
              {account.mode === "live"
                ? "Patients pay real money to your PayMongo account."
                : "Test mode: no real money moves. Paste your live keys below when your test payment worked."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <dl className="grid gap-1 sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Secret key</dt>
                <dd className="font-mono">sk_{account.mode}_••••{account.secretKeyLast4}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Patients may pay with</dt>
                <dd>{methodNames(account.methods)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Connected</dt>
                <dd>{formatManilaDate(account.connectedAt)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Last online payment</dt>
                <dd>{account.lastPaidAt ? formatManilaDate(account.lastPaidAt) : "None yet"}</dd>
              </div>
            </dl>
            <DisconnectPayMongo />
          </CardContent>
        </Card>
      )}

      {!account && (
        <Card>
          <CardHeader>
            <CardTitle>Set it up in 4 steps</CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="space-y-3 text-sm">
              {STEPS.map((step, i) => (
                <li key={step.title} className="flex gap-3">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                    {i + 1}
                  </span>
                  <div>
                    <p className="font-medium">{step.title}</p>
                    <p className="text-muted-foreground">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{account ? "Change keys" : "Connect your PayMongo account"}</CardTitle>
          <CardDescription className="flex items-center gap-1.5">
            <ShieldCheck className="size-4" aria-hidden /> Only the owner sees this page. Every change is in your audit log.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ConnectPayMongoForm reconnect={!!account} methods={account?.methods ?? ["card", "gcash", "paymaya"]} />
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 pt-6 text-sm">
          <Headset className="size-5 text-muted-foreground" aria-hidden />
          <span className="flex-1">
            Rather have us do it? <strong>Done-for-you payment setup</strong>, ₱1,500 one-time: a screen-share call where we
            set it up with you and train your front desk.
          </span>
          <Button asChild variant="outline" size="sm">
            <Link href="/app/settings/addons#service_payment_setup">Book it</Link>
          </Button>
        </CardContent>
      </Card>
    </>
  );
}
