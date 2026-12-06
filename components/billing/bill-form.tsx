"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Receipt } from "lucide-react";

import { recordBillAction } from "@/app/app/billing/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { computeBill, parsePeso } from "@/lib/billing/compute";
import { PAYMENT_METHODS, peso } from "@/lib/billing/types";
import type { PaymentMethod } from "@/types/database";

export function BillForm({
  appointmentId,
  hmos,
  defaultHmo,
  seniorOnFile,
  vatRegistered,
}: {
  appointmentId: string;
  hmos: string[];
  defaultHmo: string | null;
  seniorOnFile: string | null;
  vatRegistered: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [gross, setGross] = useState("");
  const [hmo, setHmo] = useState(defaultHmo ?? "");
  const [covered, setCovered] = useState("");
  const [seniorId, setSeniorId] = useState("");
  const [method, setMethod] = useState<PaymentMethod>(defaultHmo ? "mixed" : "cash");
  const hmoOptions = useMemo(() => [...new Set([...(defaultHmo ? [defaultHmo] : []), ...hmos])], [hmos, defaultHmo]);

  const grossValue = parsePeso(gross);
  const coveredValue = hmo ? (parsePeso(covered) ?? 0) : 0;
  const senior = !!(seniorOnFile || seniorId.trim());
  const math = grossValue !== null && coveredValue <= grossValue ? computeBill(grossValue, coveredValue, senior, vatRegistered) : null;

  function submit(form: FormData) {
    setError(null);
    startTransition(async () => {
      const result = await recordBillAction(appointmentId, form);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      router.refresh();
    });
  }

  return (
    <form action={submit} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="gross">Consultation fee and charges (₱)</Label>
          <Input
            id="gross"
            name="gross"
            inputMode="decimal"
            required
            placeholder="1,000.00"
            value={gross}
            onChange={(e) => setGross(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="orNumber">Official receipt (OR) no.</Label>
          <Input id="orNumber" name="orNumber" maxLength={40} placeholder="Optional" />
        </div>
      </div>

      <fieldset className="space-y-3 rounded-lg border p-4">
        <legend className="px-1 text-sm font-medium">HMO</legend>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="hmoProvider">Provider</Label>
            <NativeSelect id="hmoProvider" name="hmoProvider" value={hmo} onChange={(e) => setHmo(e.target.value)}>
              <option value="">No HMO (self-pay)</option>
              {hmoOptions.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="hmoCovered">HMO covers (₱)</Label>
            <Input
              id="hmoCovered"
              name="hmoCovered"
              inputMode="decimal"
              disabled={!hmo}
              placeholder="0.00"
              value={covered}
              onChange={(e) => setCovered(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="hmoLoa">LOA / approval code</Label>
            <Input id="hmoLoa" name="hmoLoa" maxLength={60} disabled={!hmo} />
          </div>
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="seniorPwdId">Senior/PWD ID</Label>
          {seniorOnFile ? (
            <p className="text-sm">
              {seniorOnFile} <span className="text-muted-foreground">(on the patient&apos;s chart)</span>
            </p>
          ) : (
            <Input
              id="seniorPwdId"
              name="seniorPwdId"
              maxLength={40}
              placeholder="Only if the patient shows one today"
              value={seniorId}
              onChange={(e) => setSeniorId(e.target.value)}
            />
          )}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="method">Payment</Label>
          <NativeSelect id="method" name="method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
            {PAYMENT_METHODS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>

      {method !== "unpaid" && (
        <div className="space-y-1.5 sm:w-1/2">
          <Label htmlFor="paid">Amount received now (₱)</Label>
          <Input id="paid" name="paid" inputMode="decimal" placeholder={math ? `${math.due.toFixed(2)} (full)` : "Full amount"} />
          <p className="text-xs text-muted-foreground">Leave blank if the patient paid in full.</p>
        </div>
      )}

      <dl className="grid gap-1 rounded-lg bg-muted/50 p-4 text-sm" aria-live="polite">
        <Row label="Charges" value={grossValue !== null ? peso(grossValue) : "–"} />
        {coveredValue > 0 && <Row label={`${hmo} covers`} value={`− ${peso(coveredValue)}`} />}
        {math && math.vatExempt > 0 && <Row label="VAT exemption (12%)" value={`− ${peso(math.vatExempt)}`} />}
        {math && math.discount > 0 && <Row label="Senior/PWD discount (20%)" value={`− ${peso(math.discount)}`} />}
        <Row label="Patient pays" value={math ? peso(math.due) : "–"} strong />
        {grossValue !== null && coveredValue > grossValue && (
          <p className="text-destructive">The HMO amount can&apos;t be more than the charges.</p>
        )}
        {senior && (
          <p className="pt-1 text-xs text-muted-foreground">
            The 20% is taken off the patient&apos;s share after the HMO pays its part
            {vatRegistered ? ", after removing VAT" : ""}. The server checks the math when you save.
          </p>
        )}
      </dl>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Receipt aria-hidden />} Save bill
      </Button>
    </form>
  );
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={strong ? "flex justify-between border-t pt-1 font-semibold" : "flex justify-between"}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
