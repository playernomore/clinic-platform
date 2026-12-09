"use client";

import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, PackagePlus, X } from "lucide-react";

import {
  applyUpgradeAction,
  declineUpgradeRequestAction,
  removeAddonAction,
  type AdminFormState,
} from "@/app/admin/(panel)/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { ADDON_UPGRADES, SERVICE_UPGRADES, UPGRADE_CATALOG, isUpgradeCode, type UpgradeCode } from "@/lib/plans";

const initial: AdminFormState = { status: "idle" };

function Message({ state }: { state: AdminFormState }) {
  if (state.status === "idle") return null;
  return (
    <p aria-live="polite" className={state.status === "ok" ? "text-sm text-emerald-700" : "text-sm text-destructive"}>
      {state.message}
    </p>
  );
}

/** Record payment for an add-on or service and apply it in one step. */
export function ApplyUpgradeForm({ clinicId, defaultCode }: { clinicId: string; defaultCode?: UpgradeCode }) {
  const [state, action, pending] = useActionState(applyUpgradeAction, initial);
  const [code, setCode] = useState<UpgradeCode>(defaultCode ?? "addon_dispensary");
  const item = UPGRADE_CATALOG[code];

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="clinicId" value={clinicId} />
      <div className="grid gap-3 sm:grid-cols-[1fr_6rem]">
        <div className="space-y-1.5">
          <Label htmlFor="upgrade-code">Add-on or service</Label>
          <NativeSelect
            id="upgrade-code"
            name="code"
            value={code}
            onChange={(event) => isUpgradeCode(event.target.value) && setCode(event.target.value)}
          >
            <optgroup label="Software add-ons">
              {ADDON_UPGRADES.map((option) => (
                <option key={option.code} value={option.code}>
                  {option.name} · {option.priceLabel}
                </option>
              ))}
            </optgroup>
            <optgroup label="Done-For-You setup (one-time)">
              {SERVICE_UPGRADES.map((option) => (
                <option key={option.code} value={option.code}>
                  {option.name} · {option.priceLabel}
                </option>
              ))}
            </optgroup>
          </NativeSelect>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="upgrade-qty">Qty</Label>
          <Input id="upgrade-qty" name="quantity" type="number" min={1} max={20} defaultValue={1} disabled={!item.stackable} />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{item.effect}</p>
      <div className="space-y-1.5">
        <Label htmlFor="upgrade-ref">Payment reference (optional)</Label>
        <Input id="upgrade-ref" name="reference" maxLength={120} placeholder="GCash ref no., bank deposit slip, OR no." />
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="paid" className="mt-1" required />
        The clinic has paid. Record a paid invoice and apply it now.
      </label>
      <Button type="submit" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <PackagePlus aria-hidden />}
        Apply {item.billingType === "one_time" ? "service" : "add-on"}
      </Button>
      <Message state={state} />
    </form>
  );
}

export function RemoveAddonButton({ clinicId, code }: { clinicId: string; code: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [state, setState] = useState<AdminFormState>(initial);
  return (
    <div className="flex flex-col items-end gap-1">
      {confirming ? (
        <div className="flex gap-1">
          <Button
            size="sm"
            variant="destructive"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                setState(await removeAddonAction(clinicId, code));
                setConfirming(false);
                router.refresh();
              })
            }
          >
            {pending && <Loader2 className="animate-spin" aria-hidden />}
            Stop 1
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirming(false)} disabled={pending}>
            Keep
          </Button>
        </div>
      ) : (
        <Button size="sm" variant="ghost" onClick={() => setConfirming(true)}>
          Stop
        </Button>
      )}
      {state.status === "error" && <p className="max-w-64 text-right text-xs text-destructive">{state.message}</p>}
    </div>
  );
}

export function DeclineRequestButton({ clinicId, requestId }: { clinicId: string; requestId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pending}
      aria-label="Decline request"
      onClick={() =>
        startTransition(async () => {
          await declineUpgradeRequestAction(clinicId, requestId);
          router.refresh();
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <X aria-hidden />}
      Decline
    </Button>
  );
}

export function BillingTypeBadge({ code }: { code: string }) {
  if (!isUpgradeCode(code)) return null;
  const type = UPGRADE_CATALOG[code].billingType;
  return <Badge variant="outline">{type === "recurring" ? "Monthly" : type === "prepaid" ? "Prepaid" : "One-time"}</Badge>;
}
