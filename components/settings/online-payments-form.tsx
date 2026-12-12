"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Link2, Loader2, Unplug } from "lucide-react";

import { connectPayMongoAction, disconnectPayMongoAction } from "@/app/app/settings/payments/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PATIENT_METHODS } from "@/lib/payments/clinic-paymongo-methods";

/** Paste the two PayMongo keys; the server checks them and sets up the webhook (035). */
export function ConnectPayMongoForm({ reconnect, methods }: { reconnect: boolean; methods: string[] }) {
  const router = useRouter();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <form
      className="space-y-4"
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = new FormData(form);
        setMessage(null);
        startTransition(async () => {
          const result = await connectPayMongoAction(data);
          setMessage({ ok: result.ok, text: result.message });
          if (result.ok) {
            form.reset();
            router.refresh();
          }
        });
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor="pm-public">Public key</Label>
        <Input id="pm-public" name="publicKey" required placeholder="pk_test_… or pk_live_…" spellCheck={false} autoComplete="off" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="pm-secret">Secret key</Label>
        <Input
          id="pm-secret"
          name="secretKey"
          type="password"
          required
          placeholder="sk_test_… or sk_live_…"
          spellCheck={false}
          autoComplete="new-password"
        />
        <p className="text-xs text-muted-foreground">
          Saved encrypted and never shown again. Never send your secret key by chat, SMS or email, not even to VELTY.
        </p>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Patients may pay with</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {PATIENT_METHODS.map((m) => (
            <label key={m.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="methods" value={m.id} defaultChecked={methods.includes(m.id)} className="size-4" />
              {m.label}
            </label>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Pick only the ones turned on in your PayMongo account.</p>
      </fieldset>
      <Button type="submit" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Link2 aria-hidden />} {reconnect ? "Save new keys" : "Connect PayMongo"}
      </Button>
      {message && (
        <p role={message.ok ? "status" : "alert"} className={message.ok ? "text-sm text-emerald-700" : "text-sm text-destructive"}>
          {message.text}
        </p>
      )}
    </form>
  );
}

export function DisconnectPayMongo() {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (!confirming) {
    return (
      <Button variant="outline" size="sm" onClick={() => setConfirming(true)}>
        <Unplug aria-hidden /> Disconnect
      </Button>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm">Stop online payments and delete your keys from VELTY Care?</span>
      <Button
        variant="destructive"
        size="sm"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await disconnectPayMongoAction();
            setMessage(result.message);
            if (result.ok) router.refresh();
          })
        }
      >
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Unplug aria-hidden />} Disconnect
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setConfirming(false)} disabled={pending}>
        Cancel
      </Button>
      {message && <p className="w-full text-sm text-muted-foreground">{message}</p>}
    </div>
  );
}
