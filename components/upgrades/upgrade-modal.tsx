"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, Sparkles, X } from "lucide-react";

import { requestUpgradeAction } from "@/app/app/settings/addons/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { UPGRADE_CATALOG, type UpgradeCode } from "@/lib/plans";

type Props = {
  code: UpgradeCode;
  /** Price from the Control Panel price list; the rate card in code when missing. */
  price?: { php: number; label: string };
  /** Only owners can send the request; others see who to ask. */
  canRequest: boolean;
  /** An open request already exists for this code. */
  requested?: boolean;
  label?: string;
  variant?: "default" | "outline" | "secondary";
  size?: "default" | "sm";
};

/**
 * The 1-click Upgrade Modal: shown wherever a locked feature is tapped
 * (templates, dispensary, audit log, SMS top-up). Sends a request; VELTY
 * Solutions applies it after payment.
 */
export function UpgradeModal({ code, price, canRequest, requested = false, label, variant = "default", size = "default" }: Props) {
  const base = UPGRADE_CATALOG[code];
  const item = price ? { ...base, pricePhp: price.php, priceLabel: price.label } : base;
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState("");
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  function open() {
    setResult(null);
    dialog.current?.showModal();
  }

  function send() {
    startTransition(async () => {
      const outcome = await requestUpgradeAction(code, quantity, note);
      setResult(outcome);
      if (outcome.ok) router.refresh();
    });
  }

  const total = item.pricePhp * (item.stackable ? quantity : 1);

  return (
    <>
      <Button type="button" variant={variant} size={size} onClick={open}>
        <Sparkles aria-hidden />
        {label ?? (requested ? "Requested" : item.billingType === "one_time" ? "Book this service" : "Upgrade")}
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby={`upgrade-${code}-title`}
        className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl border bg-background p-0 text-foreground shadow-xl backdrop:bg-black/40"
        onClick={(event) => {
          if (event.target === dialog.current) dialog.current?.close();
        }}
      >
        <div className="space-y-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id={`upgrade-${code}-title`} className="text-lg font-semibold">
                {item.name}
              </h2>
              <p className="text-sm font-medium text-primary">{item.priceLabel}</p>
            </div>
            <Button type="button" size="sm" variant="ghost" aria-label="Close" onClick={() => dialog.current?.close()}>
              <X aria-hidden />
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">{item.effect}</p>

          {result?.ok ? (
            <p role="status" className="flex gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden /> {result.message}
            </p>
          ) : canRequest ? (
            <div className="space-y-3">
              {item.stackable && (
                <div className="space-y-1.5">
                  <Label htmlFor={`upgrade-${code}-qty`}>How many?</Label>
                  <Input
                    id={`upgrade-${code}-qty`}
                    type="number"
                    min={1}
                    max={20}
                    value={quantity}
                    onChange={(event) => setQuantity(Math.min(20, Math.max(1, Math.trunc(Number(event.target.value) || 1))))}
                    className="w-24"
                  />
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor={`upgrade-${code}-note`}>Note for VELTY Solutions (optional)</Label>
                <Textarea
                  id={`upgrade-${code}-note`}
                  maxLength={500}
                  rows={2}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="Best time to reach you, preferred payment (GCash or bank)…"
                />
              </div>
              <p className="text-sm">
                Total: <strong>₱{total.toLocaleString("en-PH")}</strong>
                {item.billingType === "recurring" ? " per month" : item.billingType === "prepaid" ? " prepaid" : " one-time"}.
                We send payment details and switch it on once paid.
              </p>
              {result && !result.ok && <p className="text-sm text-destructive">{result.message}</p>}
              <Button type="button" onClick={send} disabled={pending} className="w-full">
                {pending && <Loader2 className="animate-spin" aria-hidden />}
                {requested ? "Update my request" : "Request this"}
              </Button>
            </div>
          ) : (
            <p className="rounded-lg border bg-muted/50 p-3 text-sm">Ask your clinic owner to request this from Settings → Add-ons.</p>
          )}
        </div>
      </dialog>
    </>
  );
}
