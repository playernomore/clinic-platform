"use client";

import { useActionState, useState } from "react";
import { Loader2, Wallet } from "lucide-react";

import { payAction, type PayState } from "@/app/app/subscription/actions";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type CycleOption = { id: "monthly" | "annual"; label: string; total: string; detail: string };

export function PayForm({ options, disabled, buttonLabel }: { options: CycleOption[]; disabled?: boolean; buttonLabel: string }) {
  const [state, action, pending] = useActionState<PayState, FormData>(payAction, {});
  const [cycle, setCycle] = useState<CycleOption["id"]>("monthly");
  return (
    <form action={action} className="space-y-4">
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="sr-only">Billing cycle</legend>
        {options.map((option) => (
          <label
            key={option.id}
            className={cn(
              "flex cursor-pointer flex-col gap-1 rounded-lg border p-4 text-sm",
              cycle === option.id ? "border-blue-600 bg-blue-50 ring-1 ring-blue-600" : "hover:bg-accent",
            )}
          >
            <span className="flex items-center gap-2 font-semibold">
              <input type="radio" name="cycle" value={option.id} checked={cycle === option.id} onChange={() => setCycle(option.id)} />
              {option.label}
            </span>
            <span className="text-xl font-bold">{option.total}</span>
            <span className="text-muted-foreground">{option.detail}</span>
          </label>
        ))}
      </fieldset>
      <Button type="submit" size="lg" disabled={disabled || pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Wallet aria-hidden />}
        {buttonLabel}
      </Button>
      <p className="text-xs text-muted-foreground">
        You&apos;ll go to PayMongo&apos;s secure page to pay by GCash, Maya, card, QR Ph or online banking, then come back here.
      </p>
      {state.message && (
        <p role="alert" className="text-sm text-red-700">
          {state.message}
        </p>
      )}
    </form>
  );
}
