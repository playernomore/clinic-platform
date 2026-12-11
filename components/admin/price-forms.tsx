"use client";

import { useActionState } from "react";
import { Loader2 } from "lucide-react";

import { saveAddonPricesAction, savePlanPricesAction, type PriceFormState } from "@/app/admin/(panel)/plans/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const BILLING_LABEL = { monthly: "per month", prepaid: "prepaid", one_time: "one-time" } as const;

function Status({ state }: { state: PriceFormState }) {
  if (state.status === "idle") return null;
  return (
    <p aria-live="polite" className={cn("text-sm", state.status === "error" ? "text-destructive" : "text-emerald-700")}>
      {state.message}
    </p>
  );
}

function PesoInput({ name, value, label, placeholder }: { name: string; value: number | null; label: string; placeholder?: string }) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-sm text-muted-foreground">₱</span>
      <Input
        name={name}
        defaultValue={value ?? ""}
        inputMode="numeric"
        aria-label={label}
        placeholder={placeholder}
        className="w-28 pl-6 tabular-nums"
      />
    </div>
  );
}

export type PlanPriceRow = { tier: string; name: string; monthly: number; annual: number };

export function PlanPriceForm({ product, rows, readOnly }: { product: string; rows: PlanPriceRow[]; readOnly: boolean }) {
  const [state, action, pending] = useActionState(savePlanPricesAction, { status: "idle" } as PriceFormState);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="product" value={product} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[28rem] text-sm">
          <thead>
            <tr className="border-b text-left">
              <th className="py-2 pr-4 font-medium text-muted-foreground">Plan</th>
              <th className="py-2 pr-4 font-medium text-muted-foreground">Monthly</th>
              <th className="py-2 pr-4 font-medium text-muted-foreground">Yearly, per month</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.tier} className="border-b last:border-0">
                <td className="py-2 pr-4 font-medium">{row.name}</td>
                <td className="py-2 pr-4">
                  <PesoInput name={`${row.tier}.monthly`} value={row.monthly} label={`${row.name} monthly price`} />
                </td>
                <td className="py-2 pr-4">
                  <PesoInput name={`${row.tier}.annual`} value={row.annual} label={`${row.name} yearly price per month`} />
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {Math.round((1 - row.annual / row.monthly) * 100)}% off · ₱{(row.annual * 12).toLocaleString("en-PH")} a year
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!readOnly && (
        <Button type="submit" size="sm" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />} Save plan prices
        </Button>
      )}
      <Status state={state} />
    </form>
  );
}

export type AddonPriceRow = { code: string; name: string; note: string | null; billing: keyof typeof BILLING_LABEL; price: number; priceMax: number | null };

export function AddonPriceForm({ product, rows, readOnly }: { product: string; rows: AddonPriceRow[]; readOnly: boolean }) {
  const [state, action, pending] = useActionState(saveAddonPricesAction, { status: "idle" } as PriceFormState);
  const hasRange = rows.some((row) => row.billing === "one_time");
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="product" value={product} />
      <ul className="divide-y rounded-lg border">
        {rows.map((row) => (
          <li key={row.code} className="flex flex-wrap items-center gap-3 px-4 py-2 text-sm">
            <input type="hidden" name="code" value={row.code} />
            <div className="min-w-0 flex-1 basis-56">
              <p className="font-medium">{row.name}</p>
              <p className="text-xs text-muted-foreground">
                {BILLING_LABEL[row.billing]}
                {row.note ? ` · ${row.note}` : ""}
              </p>
            </div>
            <PesoInput name={`${row.code}.price`} value={row.price} label={`${row.name} price`} />
            {hasRange && (
              <PesoInput name={`${row.code}.max`} value={row.priceMax} label={`${row.name} price up to`} placeholder="up to" />
            )}
          </li>
        ))}
      </ul>
      {!readOnly && (
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />} Save prices
        </Button>
      )}
      <Status state={state} />
    </form>
  );
}
