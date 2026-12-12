"use client";

import { useState, useTransition } from "react";
import { CheckCircle2, Plug, Unplug } from "lucide-react";

import {
  connectPayMongoAction,
  disconnectPayMongoAction,
  markRefundedAction,
  refundConsultAction,
  saveVideoSettingsAction,
  type SettingsResult,
} from "@/app/app/settings/video/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { OwnerVideoSettings } from "@/lib/video/data";
import { ACCEPT_MAX_MINUTES, ACCEPT_MIN_MINUTES, FEE_MAX_PHP, FEE_MIN_PHP, REFUND_REASON_LABEL, formatPeso } from "@/lib/video/rules";

function Notice({ result }: { result: SettingsResult | null }) {
  if (!result) return null;
  return (
    <p role={result.ok ? "status" : "alert"} className={result.ok ? "text-sm text-green-700" : "text-sm text-destructive"}>
      {result.message}
    </p>
  );
}

export function PayMongoConnect({ payMongo }: { payMongo: OwnerVideoSettings["payMongo"] }) {
  const [key, setKey] = useState("");
  const [result, setResult] = useState<SettingsResult | null>(null);
  const [pending, startTransition] = useTransition();

  if (payMongo.connected) {
    return (
      <div className="space-y-3">
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <CheckCircle2 className="size-4 text-green-700" aria-hidden />
          Connected · key ending in <code>{payMongo.keyHint}</code>
          <Badge variant={payMongo.live ? "default" : "secondary"}>{payMongo.live ? "Live" : "Test mode"}</Badge>
          {!payMongo.webhook && <Badge variant="outline">Confirms on return</Badge>}
        </p>
        <Button
          variant="outline"
          size="sm"
          disabled={pending}
          onClick={() => {
            if (!window.confirm("Disconnect PayMongo? Video consults switch off until you connect again.")) return;
            startTransition(async () => setResult(await disconnectPayMongoAction()));
          }}
        >
          <Unplug aria-hidden /> Disconnect
        </Button>
        <Notice result={result} />
      </div>
    );
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const r = await connectPayMongoAction(key);
          setResult(r);
          if (r.ok) setKey("");
        });
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor="paymongo-key">PayMongo secret key</Label>
        <Input
          id="paymongo-key"
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder="sk_live_…"
          value={key}
          onChange={(event) => setKey(event.target.value)}
        />
        <p className="text-xs text-muted-foreground">
          In PayMongo, open Developers &gt; API keys and copy the <strong>secret</strong> key. It is stored encrypted and
          never shown again. Use an sk_test_ key first if you want to try it.
        </p>
      </div>
      <Button type="submit" size="sm" disabled={pending || key.trim().length < 12}>
        <Plug aria-hidden /> Connect PayMongo
      </Button>
      <Notice result={result} />
    </form>
  );
}

export function VideoSettingsForm({ settings }: { settings: OwnerVideoSettings }) {
  const [enabled, setEnabled] = useState(settings.enabled);
  const [fee, setFee] = useState(String(settings.feePhp));
  const [minutes, setMinutes] = useState(String(settings.acceptMinutes));
  const [result, setResult] = useState<SettingsResult | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => setResult(await saveVideoSettingsAction({ enabled, feePhp: Number(fee), acceptMinutes: Number(minutes) })));
      }}
    >
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-1 size-4"
          checked={enabled}
          disabled={!settings.payMongo.connected}
          onChange={(event) => setEnabled(event.target.checked)}
        />
        <span>
          <span className="font-medium">Take video consultations</span>
          <span className="block text-muted-foreground">
            Shows &ldquo;See a doctor online&rdquo; on your website. Doctors appear only while they are online.
          </span>
        </span>
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="video-fee">Consultation fee (₱)</Label>
          <Input id="video-fee" type="number" inputMode="decimal" min={FEE_MIN_PHP} max={FEE_MAX_PHP} step="1" value={fee} onChange={(e) => setFee(e.target.value)} />
          <p className="text-xs text-muted-foreground">Paid before the call. PayMongo&apos;s fees come out of this.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="video-wait">Refund if not seen within (minutes)</Label>
          <Input
            id="video-wait"
            type="number"
            inputMode="numeric"
            min={ACCEPT_MIN_MINUTES}
            max={ACCEPT_MAX_MINUTES}
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">After this, the patient is told the clinic will refund them.</p>
        </div>
      </div>
      <Button type="submit" disabled={pending}>
        Save
      </Button>
      <Notice result={result} />
    </form>
  );
}

export type RefundRow = { id: string; name: string; feePhp: number; reason: string | null; paidAt: string | null; canRefund: boolean };

export function RefundList({ rows }: { rows: RefundRow[] }) {
  const [done, setDone] = useState<Record<string, string>>({});
  const [result, setResult] = useState<SettingsResult | null>(null);
  const [pending, startTransition] = useTransition();
  if (!rows.length) return <p className="text-sm text-muted-foreground">No refunds due.</p>;
  return (
    <div className="space-y-3">
      <ul className="divide-y rounded-lg border">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center gap-3 p-4 text-sm">
            <span className="min-w-0 flex-1">
              <span className="font-medium">{row.name}</span> · {formatPeso(row.feePhp)}
              <span className="block text-muted-foreground">{REFUND_REASON_LABEL[row.reason ?? ""] ?? "Not seen"}</span>
            </span>
            {done[row.id] ? (
              <Badge variant="secondary">{done[row.id]}</Badge>
            ) : (
              <span className="flex gap-2">
                {row.canRefund && (
                  <Button
                    size="sm"
                    disabled={pending}
                    onClick={() => {
                      if (!window.confirm(`Refund ${formatPeso(row.feePhp)} to ${row.name} through PayMongo?`)) return;
                      startTransition(async () => {
                        const r = await refundConsultAction(row.id);
                        setResult(r);
                        if (r.ok) setDone((d) => ({ ...d, [row.id]: "Refunded" }));
                      });
                    }}
                  >
                    Refund now
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() =>
                    startTransition(async () => {
                      const r = await markRefundedAction(row.id);
                      setResult(r);
                      if (r.ok) setDone((d) => ({ ...d, [row.id]: "Marked refunded" }));
                    })
                  }
                >
                  Refunded in PayMongo
                </Button>
              </span>
            )}
          </li>
        ))}
      </ul>
      <Notice result={result} />
    </div>
  );
}
