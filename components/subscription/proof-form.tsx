"use client";

import { useActionState } from "react";
import { CheckCircle2, Loader2, Upload } from "lucide-react";

import { proofAction, type ProofState } from "@/app/app/subscription/actions";
import { Button } from "@/components/ui/button";

/**
 * Paid by GCash, Maya or bank transfer? The owner uploads the screenshot or PDF here.
 * It goes to VELTY Admin for checking; the receipt appears on this page once it is approved.
 */
export function ProofForm({ amountPhp, today }: { amountPhp: number; today: string }) {
  const [state, action, pending] = useActionState<ProofState, FormData>(proofAction, {});

  if (state.sent) {
    return (
      <div role="status" className="flex gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
        <CheckCircle2 className="size-5 shrink-0" aria-hidden />
        Thank you! We received your proof and will check it within one business day. Your receipt appears here once it is approved.
      </div>
    );
  }

  return (
    <form action={action} className="space-y-3 rounded-lg border p-4 text-sm">
      <p className="font-medium">Paid by GCash, Maya or bank transfer? Send us your proof.</p>
      <p className="text-muted-foreground">
        For payment details, email{" "}
        <a className="font-medium underline" href="mailto:billing@veltysolutions.com">billing@veltysolutions.com</a>.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1">
          <span>How you paid</span>
          <select name="method" required defaultValue="gcash" className="h-9 rounded-md border bg-background px-2">
            <option value="gcash">GCash</option>
            <option value="maya">Maya</option>
            <option value="bank_transfer">Bank transfer</option>
          </select>
        </label>
        <label className="grid gap-1">
          <span>Amount paid (₱)</span>
          <input name="amount" required inputMode="decimal" defaultValue={String(amountPhp)} className="h-9 rounded-md border bg-background px-2" />
        </label>
        <label className="grid gap-1">
          <span>Reference no. (optional)</span>
          <input name="reference" maxLength={120} className="h-9 rounded-md border bg-background px-2" />
        </label>
        <label className="grid gap-1">
          <span>Date paid</span>
          <input name="paid_on" type="date" max={today} defaultValue={today} className="h-9 rounded-md border bg-background px-2" />
        </label>
      </div>
      <label className="grid gap-1">
        <span>Screenshot or PDF of the payment (JPG, PNG or PDF, up to 10 MB)</span>
        <input name="proof" type="file" required accept="image/jpeg,image/png,application/pdf" className="text-sm" />
      </label>
      <Button type="submit" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Upload aria-hidden />}
        Send proof
      </Button>
      {state.message && (
        <p role="alert" className="text-sm text-red-700">
          {state.message}
        </p>
      )}
    </form>
  );
}
