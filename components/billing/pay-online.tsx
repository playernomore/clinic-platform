"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, CreditCard, Loader2 } from "lucide-react";

import { createPayLinkAction, type PayLinkActionResult } from "@/app/app/billing/actions";
import { Button } from "@/components/ui/button";

/**
 * 035: make a "Pay online" link for what the patient still owes. Staff send it by SMS or chat, or the
 * patient scans the QR at the counter. The bill marks itself paid when PayMongo confirms.
 */
export function PayOnline({ billId, openUrl }: { billId: string; openUrl: string | null }) {
  const router = useRouter();
  const [link, setLink] = useState<Extract<PayLinkActionResult, { ok: true }> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();
  const url = link?.url ?? openUrl;

  return (
    <div className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          disabled={pending}
          onClick={() => {
            setError(null);
            startTransition(async () => {
              const result = await createPayLinkAction(billId);
              if (!result.ok) setError(result.message);
              else {
                setLink(result);
                setCopied(false);
                router.refresh();
              }
            });
          }}
        >
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <CreditCard aria-hidden />}{" "}
          {url ? "Make a new pay link" : "Pay online"}
        </Button>
        {url && (
          <Button
            size="sm"
            variant="outline"
            onClick={async () => {
              await navigator.clipboard.writeText(url).catch(() => undefined);
              setCopied(true);
            }}
          >
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? "Copied" : "Copy link"}
          </Button>
        )}
      </div>
      {link && (
        <div className="flex flex-wrap items-start gap-4 text-sm">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={link.qr} alt="QR code of the pay link" width={160} height={160} className="rounded border" />
          <div className="space-y-1">
            <p>
              Link for <strong>{link.amount}</strong>. Send it to the patient, or let them scan the QR.
            </p>
            {link.test && <p className="text-amber-700">Test mode: no real money moves. Pay with a PayMongo test card.</p>}
            <p className="break-all font-mono text-xs text-muted-foreground">{link.url}</p>
          </div>
        </div>
      )}
      {!link && url && <p className="break-all font-mono text-xs text-muted-foreground">{url}</p>}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
