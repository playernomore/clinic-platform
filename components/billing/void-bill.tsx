"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban, Loader2 } from "lucide-react";

import { voidBillAction } from "@/app/app/billing/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Void with a reason; the old bill stays in the log for the audit trail. */
export function VoidBill({ billId }: { billId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!open) {
    return (
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Ban aria-hidden /> Void &amp; rebill
      </Button>
    );
  }
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        setMessage(null);
        startTransition(async () => {
          const result = await voidBillAction(billId, reason);
          if (!result.ok) setMessage(result.message);
          else router.refresh();
        });
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor={`void-${billId}`}>Reason for voiding</Label>
        <Input
          id={`void-${billId}`}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={200}
          required
          minLength={3}
          placeholder="e.g. Wrong amount"
          className="w-64"
        />
      </div>
      <Button type="submit" variant="destructive" size="sm" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Ban aria-hidden />} Void bill
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={pending}>
        Cancel
      </Button>
      {message && (
        <p role="alert" className="w-full text-sm text-destructive">
          {message}
        </p>
      )}
    </form>
  );
}
