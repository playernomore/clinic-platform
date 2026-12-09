"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileCheck2, Loader2, Send, XCircle } from "lucide-react";

import { invoiceAction } from "@/app/admin/(panel)/quotes/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { SalesInvoiceKind, SalesInvoiceStatus } from "@/types/database";

export function InvoiceActions({ id, kind, status }: { id: string; kind: SalesInvoiceKind; status: SalesInvoiceStatus }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [reference, setReference] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  function run(action: "send" | "void" | "convert" | "pay") {
    startTransition(async () => {
      const result = await invoiceAction(id, action, action === "pay" ? reference : null);
      setMessage({ ok: result.ok, text: result.message });
      if (result.ok) router.refresh();
    });
  }

  if (status === "paid" || status === "void") return null;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {status === "draft" && (
          <Button variant="outline" size="sm" onClick={() => run("send")} disabled={pending}>
            <Send aria-hidden /> Mark as sent
          </Button>
        )}
        {kind === "quote" && (
          <Button variant="outline" size="sm" onClick={() => run("convert")} disabled={pending}>
            <FileCheck2 aria-hidden /> Accepted: turn into invoice
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={() => run("void")} disabled={pending}>
          <XCircle aria-hidden /> Void
        </Button>
      </div>
      {kind === "invoice" && (
        <div className="flex flex-wrap items-end gap-2 rounded-lg border bg-muted/30 p-3">
          <div className="space-y-1">
            <Label htmlFor="pay-ref" className="text-xs">
              Payment reference (GCash / bank)
            </Label>
            <Input id="pay-ref" maxLength={120} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="GCash ref 1234567890" />
          </div>
          <Button size="sm" onClick={() => run("pay")} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <CheckCircle2 aria-hidden />}
            Mark paid &amp; apply
          </Button>
        </div>
      )}
      {message && (
        <p aria-live="polite" className={message.ok ? "text-sm text-emerald-700" : "text-sm text-destructive"}>
          {message.text}
        </p>
      )}
    </div>
  );
}
