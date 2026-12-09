"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, Minus, Plus, Printer, Trash2 } from "lucide-react";

import { dispenseAction } from "@/app/app/dispensary/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import {
  DISCOUNT_LABEL,
  allocateFefo,
  saleMath,
  stockByMedicine,
  type CartLine,
  type SaleAllocation,
} from "@/lib/dispensary/rules";
import type { DispensaryBatchRow, DispensaryDiscountType } from "@/types/database";

const peso = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" });

type Props = {
  batches: DispensaryBatchRow[];
  today: string;
  vatRegistered: boolean;
  initialCart: CartLine[];
  patient: { id: string; name: string; seniorPwdId: string | null } | null;
  appointmentId: string | null;
};

export function DispensaryCheckout(props: Props) {
  const router = useRouter();
  const stock = useMemo(() => stockByMedicine(props.batches, props.today), [props.batches, props.today]);
  const [cart, setCart] = useState<CartLine[]>(props.initialCart);
  const [pick, setPick] = useState("");
  const [discount, setDiscount] = useState<DispensaryDiscountType>(props.patient?.seniorPwdId ? "senior_citizen" : "none");
  const [discountId, setDiscountId] = useState(props.patient?.seniorPwdId ?? "");
  const [result, setResult] = useState<{ ok: boolean; message: string; saleId?: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const lines = cart.map((line) => {
    const allocations = allocateFefo(props.batches, line.name, line.quantity, props.today);
    return { ...line, allocations, available: stock.find((s) => s.name.toLowerCase() === line.name.toLowerCase())?.available ?? 0 };
  });
  const allocations: SaleAllocation[] = lines.flatMap((l) => l.allocations ?? []);
  const short = lines.some((l) => !l.allocations);
  const math = saleMath(allocations, discount, props.vatRegistered);

  function add(name: string) {
    if (!name) return;
    setCart((items) =>
      items.some((i) => i.name === name) ? items.map((i) => (i.name === name ? { ...i, quantity: i.quantity + 1 } : i)) : [...items, { name, quantity: 1 }],
    );
    setPick("");
    setResult(null);
  }
  function setQty(name: string, quantity: number) {
    setCart((items) => items.map((i) => (i.name === name ? { ...i, quantity: Math.max(1, Math.min(100000, quantity || 1)) } : i)));
  }

  function submit() {
    setResult(null);
    startTransition(async () => {
      const res = await dispenseAction({
        items: cart,
        discount,
        discountId,
        patientId: props.patient?.id ?? null,
        appointmentId: props.appointmentId,
      });
      setResult(res);
      if (res.ok) {
        setCart([]);
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-4">
      {props.patient && (
        <p className="text-sm">
          For <span className="font-medium">{props.patient.name}</span>
          {props.patient.seniorPwdId ? " · Senior/PWD on file" : ""}
        </p>
      )}
      <div className="flex gap-2">
        <NativeSelect aria-label="Add a medicine" value={pick} onChange={(e) => add(e.target.value)} className="flex-1">
          <option value="">Add a medicine…</option>
          {stock.map((s) => (
            <option key={s.name} value={s.name}>
              {s.name} · {s.available} on hand · {peso.format(s.nextPrice)}/tab
            </option>
          ))}
        </NativeSelect>
      </div>

      {lines.length > 0 ? (
        <ul className="divide-y rounded-lg border">
          {lines.map((line) => (
            <li key={line.name} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{line.name}</span>
                {!line.allocations ? (
                  <span className="block text-xs text-destructive">Only {line.available} unexpired on hand.</span>
                ) : (
                  line.allocations.length > 1 && (
                    <span className="block text-xs text-muted-foreground">
                      From {line.allocations.map((a) => `lot ${a.lot ?? "—"} (${a.quantity})`).join(", ")}
                    </span>
                  )
                )}
              </span>
              <Button type="button" variant="outline" size="icon" aria-label="One less" onClick={() => setQty(line.name, line.quantity - 1)}>
                <Minus aria-hidden />
              </Button>
              <Input
                aria-label={`Quantity of ${line.name}`}
                inputMode="numeric"
                className="w-20 text-center"
                value={line.quantity}
                onChange={(e) => setQty(line.name, Number(e.target.value.replace(/\D/g, "")))}
              />
              <Button type="button" variant="outline" size="icon" aria-label="One more" onClick={() => setQty(line.name, line.quantity + 1)}>
                <Plus aria-hidden />
              </Button>
              <span className="w-24 text-right tabular-nums">
                {line.allocations ? peso.format(saleMath(line.allocations, "none", false).subtotal) : "—"}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remove ${line.name}`}
                onClick={() => setCart((items) => items.filter((i) => i.name !== line.name))}
              >
                <Trash2 aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No items yet.</p>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="discount">Discount</Label>
          <NativeSelect id="discount" value={discount} onChange={(e) => setDiscount(e.target.value as DispensaryDiscountType)}>
            {(Object.keys(DISCOUNT_LABEL) as DispensaryDiscountType[]).map((key) => (
              <option key={key} value={key}>
                {DISCOUNT_LABEL[key]}
              </option>
            ))}
          </NativeSelect>
        </div>
        {discount !== "none" && (
          <div className="space-y-1.5">
            <Label htmlFor="discount-id">ID number</Label>
            <Input id="discount-id" value={discountId} maxLength={40} onChange={(e) => setDiscountId(e.target.value)} />
          </div>
        )}
      </div>

      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 rounded-lg bg-muted/40 p-3 text-sm tabular-nums">
        <dt>Subtotal</dt>
        <dd className="text-right">{peso.format(math.subtotal)}</dd>
        {discount !== "none" && (
          <>
            {props.vatRegistered && (
              <>
                <dt>VAT exempt (12%)</dt>
                <dd className="text-right">−{peso.format(math.vatExempt)}</dd>
              </>
            )}
            <dt>{discount === "pwd" ? "PWD" : "Senior"} discount (20%)</dt>
            <dd className="text-right">−{peso.format(math.discount)}</dd>
          </>
        )}
        <dt className="font-semibold">Total</dt>
        <dd className="text-right font-semibold">{peso.format(math.total)}</dd>
      </dl>
      {discount !== "none" && (
        <p className="text-xs text-muted-foreground">
          Discount applies to eligible medicines only{props.vatRegistered ? ", after removing 12% VAT" : ""}.
        </p>
      )}

      <Button type="button" onClick={submit} disabled={pending || !cart.length || short || (discount !== "none" && !discountId.trim())}>
        {pending && <LoaderCircle className="animate-spin" aria-hidden />} Record sale
      </Button>
      {result && (
        <p className={result.ok ? "flex flex-wrap items-center gap-2 text-sm text-emerald-700" : "text-sm text-destructive"} role={result.ok ? "status" : "alert"}>
          {result.message}
          {result.saleId && (
            <a className="inline-flex items-center gap-1 underline" href={`/api/dispensary/sales/${result.saleId}/slip`} target="_blank" rel="noopener">
              <Printer className="size-4" aria-hidden /> Print charge slip
            </a>
          )}
        </p>
      )}
    </div>
  );
}
