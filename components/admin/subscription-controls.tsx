"use client";

import { useActionState, useState, useTransition } from "react";
import { Loader2, Mail, Wallet } from "lucide-react";

import { recordPaymentAction, resendReceiptAction, type AdminFormState } from "@/app/admin/(panel)/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

const initial: AdminFormState = { status: "idle" };

const METHODS: [string, string][] = [
  ["gcash", "GCash"],
  ["paymaya", "Maya"],
  ["bank_transfer", "Bank transfer"],
  ["cash", "Cash"],
  ["otc", "Over the counter"],
  ["card", "Card (outside PayMongo)"],
  ["other", "Other"],
];

function Message({ state }: { state: AdminFormState }) {
  if (state.status === "idle") return null;
  return (
    <p aria-live="polite" className={state.status === "ok" ? "text-sm text-emerald-700" : "text-sm text-destructive"}>
      {state.message}
    </p>
  );
}

/** Mark paid: records a GCash / bank / cash payment, moves paid-until and emails the receipt. */
export function RecordPaymentForm({ clinicId, monthlyPhp, annualPhp, today }: { clinicId: string; monthlyPhp: number; annualPhp: number; today: string }) {
  const [state, action, pending] = useActionState(recordPaymentAction, initial);
  const [cycle, setCycle] = useState<"monthly" | "annual">("monthly");
  const [amount, setAmount] = useState(String(monthlyPhp));
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="clinicId" value={clinicId} />
      <div className="grid gap-1.5">
        <Label htmlFor="pay-cycle">Period</Label>
        <NativeSelect
          id="pay-cycle"
          name="cycle"
          value={cycle}
          onChange={(event) => {
            const next = event.target.value as "monthly" | "annual";
            setCycle(next);
            setAmount(String(next === "annual" ? annualPhp : monthlyPhp));
          }}
        >
          <option value="monthly">1 month</option>
          <option value="annual">12 months</option>
        </NativeSelect>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="pay-amount">Amount received (₱)</Label>
        <Input id="pay-amount" name="amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="pay-method">Paid by</Label>
        <NativeSelect id="pay-method" name="method" defaultValue="gcash">
          {METHODS.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="pay-date">Date received</Label>
        <Input id="pay-date" name="paidOn" type="date" defaultValue={today} max={today} />
      </div>
      <div className="grid gap-1.5 sm:col-span-2">
        <Label htmlFor="pay-ref">Reference no. (GCash ref, bank ref)</Label>
        <Input id="pay-ref" name="reference" maxLength={80} />
      </div>
      <div className="grid gap-1.5 sm:col-span-2">
        <Label htmlFor="pay-note">Internal note (optional)</Label>
        <Textarea id="pay-note" name="note" maxLength={300} rows={2} placeholder="e.g. 20% second-app discount" />
      </div>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" name="emailReceipt" defaultChecked /> Email the receipt to the owner
      </label>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Wallet aria-hidden />}
          Mark paid
        </Button>
        <Message state={state} />
      </div>
    </form>
  );
}

export function ResendReceiptButton({ clinicId, paymentId }: { clinicId: string; paymentId: string }) {
  const [pending, start] = useTransition();
  const [state, setState] = useState<AdminFormState>(initial);
  return (
    <span className="inline-flex items-center gap-2">
      <Button variant="ghost" size="sm" disabled={pending} onClick={() => start(async () => setState(await resendReceiptAction(clinicId, paymentId)))}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Mail aria-hidden />} Email receipt
      </Button>
      <Message state={state} />
    </span>
  );
}
