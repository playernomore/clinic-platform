"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Check, Copy, KeyRound, Loader2 } from "lucide-react";

import {
  createStoreAction,
  decideUpgradeAction,
  storeMemberActiveAction,
  updateBusinessTypeAction,
  updateStorePackageAction,
  type InventoryFormState,
} from "@/app/admin/(panel)/inventory/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  INVENTORY_BUSINESS_NAMES,
  INVENTORY_BUSINESS_TYPES,
  INVENTORY_PLANS,
  INVENTORY_TIERS,
  LOGBOOK_ADDON_PRICE_PHP,
  storeUrl,
  UNLIMITED_BRANCHES,
  type InventoryBusinessType,
  type InventoryTier,
} from "@/lib/inventory/plans";
import { cn, formatPeso } from "@/lib/utils";

const initial: InventoryFormState = { status: "idle" };
const GIB = 1024 ** 3;

function Feedback({ state }: { state: InventoryFormState }) {
  if (state.status === "idle") return null;
  return (
    <p aria-live="polite" className={cn("text-sm", state.status === "ok" ? "text-emerald-700" : "text-destructive")}>
      {state.message}
    </p>
  );
}

function TierPicker({ tier, current, onPick }: { tier: InventoryTier; current?: InventoryTier; onPick: (t: InventoryTier) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {INVENTORY_TIERS.map((item) => {
        const plan = INVENTORY_PLANS[item];
        return (
          <label
            key={item}
            className={cn(
              "cursor-pointer rounded-xl border p-3 text-sm has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50",
              tier === item && "border-primary ring-1 ring-primary",
            )}
          >
            <input type="radio" name="tier" value={item} checked={tier === item} onChange={() => onPick(item)} className="sr-only" />
            <span className="flex items-center justify-between gap-2 font-semibold">
              Package {plan.pkg}
              {current === item && <Badge variant="outline">Current</Badge>}
            </span>
            <span className="block text-muted-foreground">
              {plan.name} · {formatPeso(plan.monthlyPricePhp)}/mo
            </span>
          </label>
        );
      })}
    </div>
  );
}

function BusinessTypePicker({
  value,
  current,
  onPick,
}: {
  value: InventoryBusinessType;
  current?: InventoryBusinessType;
  onPick: (t: InventoryBusinessType) => void;
}) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-medium">Business type</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        {INVENTORY_BUSINESS_TYPES.map((item) => (
          <label
            key={item}
            className={cn(
              "cursor-pointer rounded-xl border p-3 text-sm has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50",
              value === item && "border-primary ring-1 ring-primary",
            )}
          >
            <input type="radio" name="businessType" value={item} checked={value === item} onChange={() => onPick(item)} className="sr-only" />
            <span className="flex items-center justify-between gap-2 font-semibold">
              {INVENTORY_BUSINESS_NAMES[item].name}
              {current === item && <Badge variant="outline">Current</Badge>}
            </span>
            <span className="block text-muted-foreground">{INVENTORY_BUSINESS_NAMES[item].hint}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function branchesText(n: number): string {
  return n >= UNLIMITED_BRANCHES ? "unlimited branches" : `${n} branch${n === 1 ? "" : "es"}`;
}

// -----------------------------------------------------------------------------
// New store
// -----------------------------------------------------------------------------

export function NewStoreForm({ rootDomain }: { rootDomain: string }) {
  const [state, action, pending] = useActionState(createStoreAction, initial);
  const [tier, setTier] = useState<InventoryTier>("starter");
  const [businessType, setBusinessType] = useState<InventoryBusinessType>("pharmacy");
  const [slug, setSlug] = useState("");

  if (state.status === "ok" && state.storeId) {
    return <StoreCreated state={state} />;
  }

  return (
    <form action={action} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="name">Store name</Label>
          <Input id="name" name="name" required minLength={2} maxLength={120} placeholder="Botika ni Aling Nena" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="slug">Web address</Label>
          <Input
            id="slug"
            name="slug"
            required
            pattern="[a-z0-9](?:[a-z0-9\-]{0,61}[a-z0-9])?"
            value={slug}
            onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
            placeholder="botika-nena"
          />
          <p className="text-xs text-muted-foreground">{storeUrl(slug || "your-store", rootDomain)}</p>
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="address">Address (optional)</Label>
          <Input id="address" name="address" maxLength={200} placeholder="Rizal St., San Fernando, La Union" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ownerName">Owner&apos;s name (optional)</Label>
          <Input id="ownerName" name="ownerName" maxLength={120} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ownerEmail">Owner&apos;s email</Label>
          <Input id="ownerEmail" name="ownerEmail" type="email" required />
        </div>
      </div>
      <BusinessTypePicker value={businessType} onPick={setBusinessType} />
      <TierPicker tier={tier} onPick={setTier} />
      <p className="text-sm text-muted-foreground">
        Starts with {INVENTORY_PLANS[tier].maxCounters} counter(s), {branchesText(INVENTORY_PLANS[tier].maxBranches)} and 10 GB
        storage. You can change these on the store&apos;s page.
      </p>
      <Feedback state={state} />
      <Button type="submit" disabled={pending}>
        {pending && <Loader2 className="animate-spin" aria-hidden />} Create store
      </Button>
    </form>
  );
}

function StoreCreated({ state }: { state: InventoryFormState }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-4">
      <p className="text-emerald-700">{state.message}</p>
      {state.tempPassword && state.tempPassword !== "demo-only" && (
        <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <p className="flex items-center gap-2 font-medium">
            <KeyRound className="size-4" aria-hidden /> Temporary password, shown only once
          </p>
          <div className="flex items-center gap-2">
            <code className="rounded bg-white px-2 py-1 font-mono text-base">{state.tempPassword}</code>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                void navigator.clipboard.writeText(state.tempPassword ?? "");
                setCopied(true);
              }}
            >
              {copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? "Copied" : "Copy"}
            </Button>
          </div>
          <p>Send it to the owner privately. They sign in at their store&apos;s address with their email and this password.</p>
        </div>
      )}
      <Button asChild>
        <Link href={`/admin/inventory/${state.storeId}`}>Open the store</Link>
      </Button>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Package & limits
// -----------------------------------------------------------------------------

type PackageProps = {
  storeId: string;
  tier: InventoryTier;
  maxCounters: number;
  maxBranches: number;
  storageLimitBytes: number;
  logbookAddon: boolean;
  googleDrive: boolean;
  businessType: InventoryBusinessType;
};

export function StorePackageForm(props: PackageProps) {
  const [state, action, pending] = useActionState(updateStorePackageAction, initial);
  const [tier, setTier] = useState<InventoryTier>(props.tier);
  const [counters, setCounters] = useState(props.maxCounters);
  const [branches, setBranches] = useState(props.maxBranches);
  const [drive, setDrive] = useState(props.googleDrive);
  const plan = INVENTORY_PLANS[tier];

  function pick(next: InventoryTier) {
    setTier(next);
    const p = INVENTORY_PLANS[next];
    setCounters(Math.max(p.maxCounters, next === props.tier ? props.maxCounters : 0));
    setBranches(Math.max(p.maxBranches, next === props.tier ? props.maxBranches : 0));
    setDrive(next === props.tier ? props.googleDrive : p.googleDrive);
  }

  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="storeId" value={props.storeId} />
      <TierPicker tier={tier} current={props.tier} onPick={pick} />
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="maxCounters">Counters</Label>
          <Input id="maxCounters" name="maxCounters" type="number" min={1} max={99} value={counters} onChange={(e) => setCounters(Number(e.target.value))} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="maxBranches">Branches</Label>
          <Input
            id="maxBranches"
            name="maxBranches"
            type="number"
            min={1}
            max={UNLIMITED_BRANCHES}
            value={branches}
            onChange={(e) => setBranches(Number(e.target.value))}
            aria-describedby="maxBranchesHint"
          />
          <p id="maxBranchesHint" className="text-xs text-muted-foreground">
            {branches >= UNLIMITED_BRANCHES ? "Unlimited" : `${UNLIMITED_BRANCHES} = unlimited`}
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="storageGb">Storage (GB)</Label>
          <Input id="storageGb" name="storageGb" type="number" min={1} max={10000} step={0.5} defaultValue={Math.round((props.storageLimitBytes / GIB) * 10) / 10} />
        </div>
      </div>
      <div className="space-y-2 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            name="logbookAddon"
            defaultChecked={props.logbookAddon || plan.logbookIncluded}
            disabled={plan.logbookIncluded}
            key={tier}
          />
          {props.businessType === "retail" ? "Sales report CSV export" : "Senior/PWD and Rx logbook export"}{" "}
          {plan.logbookIncluded ? "(included in this package)" : `(add-on, ${formatPeso(LOGBOOK_ADDON_PRICE_PHP)}/mo)`}
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="googleDrive" checked={drive} onChange={(e) => setDrive(e.target.checked)} />
          Google Drive backup
        </label>
      </div>
      <Feedback state={state} />
      <Button type="submit" disabled={pending}>
        {pending && <Loader2 className="animate-spin" aria-hidden />} Save package
      </Button>
    </form>
  );
}

// -----------------------------------------------------------------------------
// Business type
// -----------------------------------------------------------------------------

export function StoreBusinessTypeForm({ storeId, businessType }: { storeId: string; businessType: InventoryBusinessType }) {
  const [state, action, pending] = useActionState(updateBusinessTypeAction, initial);
  const [value, setValue] = useState(businessType);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="storeId" value={storeId} />
      <BusinessTypePicker value={value} current={businessType} onPick={setValue} />
      {value !== businessType && (
        <p className="text-sm text-muted-foreground">
          {value === "retail"
            ? "The store will stop showing Senior/PWD checkout, Rx capture, logbooks and FDA LTO. Nothing is deleted."
            : "The store will show Senior/PWD checkout, Rx capture, logbooks and FDA LTO again."}{" "}
          Stock, batches and sales are not changed.
        </p>
      )}
      <Feedback state={state} />
      <Button type="submit" disabled={pending || value === businessType}>
        {pending && <Loader2 className="animate-spin" aria-hidden />} Save business type
      </Button>
    </form>
  );
}

// -----------------------------------------------------------------------------
// Upgrade requests and members
// -----------------------------------------------------------------------------

export function UpgradeDecision({ storeId, requestId }: { storeId: string; requestId: string }) {
  const [state, action, pending] = useActionState(decideUpgradeAction, initial);
  return (
    <form action={action} className="space-y-1">
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="requestId" value={requestId} />
      <div className="flex gap-2">
        <Button type="submit" name="decision" value="approve" size="sm" disabled={pending}>
          Approve
        </Button>
        <Button type="submit" name="decision" value="reject" size="sm" variant="outline" disabled={pending}>
          Decline
        </Button>
      </div>
      <Feedback state={state} />
    </form>
  );
}

export function StoreMemberToggle({ storeId, memberId, active }: { storeId: string; memberId: string; active: boolean }) {
  const [state, action, pending] = useActionState(storeMemberActiveAction, initial);
  return (
    <form action={action} className="space-y-1">
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="memberId" value={memberId} />
      <input type="hidden" name="active" value={String(!active)} />
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        {active ? "Turn off" : "Turn on"}
      </Button>
      <Feedback state={state} />
    </form>
  );
}
