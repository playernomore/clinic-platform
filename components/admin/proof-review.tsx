"use client";

import { useActionState, useState } from "react";
import { Check, Loader2, X } from "lucide-react";

import { approveProofAction, rejectProofAction, type AdminFormState } from "@/app/admin/(panel)/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const initial: AdminFormState = { status: "idle" };

function Message({ state }: { state: AdminFormState }) {
  if (state.status === "idle") return null;
  return (
    <p aria-live="polite" className={state.status === "ok" ? "text-sm text-emerald-700" : "text-sm text-destructive"}>
      {state.message}
    </p>
  );
}

/** Approve (moves the paid period, receipt) or reject (reason shown to the clinic) one uploaded proof. */
export function ProofReview({ paymentId, amountPhp, paidOn }: { paymentId: string; amountPhp: number; paidOn: string }) {
  const [approveState, approve, approving] = useActionState(approveProofAction, initial);
  const [rejectState, reject, rejecting] = useActionState(rejectProofAction, initial);
  const [rejectOpen, setRejectOpen] = useState(false);
  const done = approveState.status === "ok" || rejectState.status === "ok";
  return (
    <div className="space-y-3">
      <form action={approve} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="paymentId" value={paymentId} />
        <div className="space-y-1">
          <Label htmlFor={`amt-${paymentId}`}>Amount received (₱)</Label>
          <Input id={`amt-${paymentId}`} name="amount" inputMode="decimal" defaultValue={String(amountPhp)} className="w-36" />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`date-${paymentId}`}>Paid on</Label>
          <Input id={`date-${paymentId}`} name="paidOn" type="date" defaultValue={paidOn} className="w-40" />
        </div>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" name="emailReceipt" defaultChecked /> Email receipt
        </label>
        <Button type="submit" disabled={approving || done}>
          {approving ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />}
          Approve
        </Button>
        <Button type="button" variant="outline" disabled={done} onClick={() => setRejectOpen((open) => !open)}>
          <X aria-hidden /> Reject
        </Button>
      </form>
      {rejectOpen && !done && (
        <form action={reject} className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="paymentId" value={paymentId} />
          <div className="min-w-0 flex-1 space-y-1">
            <Label htmlFor={`why-${paymentId}`}>Reason (the clinic sees this)</Label>
            <Input id={`why-${paymentId}`} name="reason" maxLength={200} placeholder="e.g. We can't find this reference number" required />
          </div>
          <Button type="submit" variant="destructive" disabled={rejecting}>
            {rejecting && <Loader2 className="animate-spin" aria-hidden />}
            Confirm reject
          </Button>
        </form>
      )}
      <Message state={approveState} />
      <Message state={rejectState} />
    </div>
  );
}
