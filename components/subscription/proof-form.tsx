"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";

export type ProofCycleOption = { id: "monthly" | "annual"; label: string; total: string; amount: number };

const METHODS = [
  { id: "gcash", label: "GCash" },
  { id: "paymaya", label: "Maya" },
  { id: "bank_transfer", label: "Bank transfer" },
  { id: "other", label: "Other" },
] as const;

const MAX_BYTES = 5 * 1024 * 1024;

export function ProofForm({ options, today, disabled }: { options: ProofCycleOption[]; today: string; disabled?: boolean }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [cycle, setCycle] = useState<ProofCycleOption["id"]>("monthly");
  const [amount, setAmount] = useState(String(options[0]?.amount ?? ""));
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const file = form.get("file");
    if (file instanceof File && file.size > MAX_BYTES) {
      setResult({ ok: false, message: "The image is too large. The limit is 5 MB." });
      return;
    }
    setPending(true);
    setResult(null);
    try {
      const response = await fetch("/api/subscription/proof", { method: "POST", body: form });
      const body = (await response.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
      const ok = response.ok && !!body?.ok;
      setResult({ ok, message: body?.message ?? (ok ? "Sent." : "Something went wrong. Please try again.") });
      if (ok) {
        formRef.current?.reset();
        router.refresh();
      }
    } catch {
      setResult({ ok: false, message: "No connection. Please try again." });
    } finally {
      setPending(false);
    }
  }

  return (
    <form ref={formRef} onSubmit={submit} className="space-y-5">
      <fieldset className="grid min-w-0 gap-3 sm:grid-cols-2" disabled={disabled || pending}>
        <legend className="mb-2 text-sm font-medium">What did you pay for?</legend>
        {options.map((option) => (
          <label
            key={option.id}
            className={cn(
              "flex cursor-pointer flex-col gap-1 rounded-lg border p-4 text-sm",
              cycle === option.id ? "border-blue-600 bg-blue-50 ring-1 ring-blue-600" : "hover:bg-accent",
            )}
          >
            <span className="flex items-center gap-2 font-semibold">
              <input
                type="radio"
                name="cycle"
                value={option.id}
                checked={cycle === option.id}
                onChange={() => {
                  setCycle(option.id);
                  setAmount(String(option.amount));
                }}
              />
              {option.label}
            </span>
            <span className="text-lg font-bold">{option.total}</span>
          </label>
        ))}
      </fieldset>

      <fieldset className="grid min-w-0 gap-4 sm:grid-cols-2" disabled={disabled || pending}>
        <div className="space-y-1.5">
          <Label htmlFor="proof-method">Paid by</Label>
          <NativeSelect id="proof-method" name="method" defaultValue="gcash">
            {METHODS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="proof-amount">Amount paid (₱)</Label>
          <Input
            id="proof-amount"
            name="amount"
            inputMode="decimal"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="proof-reference">Reference number</Label>
          <Input id="proof-reference" name="reference" required minLength={4} maxLength={80} placeholder="e.g. 1012 345 678901" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="proof-date">Date paid</Label>
          <Input id="proof-date" name="paidOn" type="date" required max={today} defaultValue={today} />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="proof-file">Screenshot or photo of the receipt (PNG or JPG, up to 5 MB)</Label>
          <Input id="proof-file" name="file" type="file" accept="image/png,image/jpeg" required />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="proof-note">Note for VELTY (optional)</Label>
          <Input id="proof-note" name="note" maxLength={300} />
        </div>
      </fieldset>

      <Button type="submit" size="lg" disabled={disabled || pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Upload aria-hidden />}
        Send proof of payment
      </Button>
      {result && (
        <p role={result.ok ? "status" : "alert"} className={cn("text-sm", result.ok ? "text-emerald-700" : "text-red-700")}>
          {result.message}
        </p>
      )}
    </form>
  );
}
