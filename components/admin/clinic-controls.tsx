"use client";

import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BadgeCheck, Globe, BarChart3, BellRing, CalendarPlus, Loader2, Mail, MessageSquareText, PauseCircle, PlayCircle, Receipt, TriangleAlert } from "lucide-react";

import {
  adminInviteAction,
  adjustSmsCreditsAction,
  adminMemberActiveAction,
  changePackageAction,
  convertTrialAction,
  extendTrialAction,
  previewRemindersAction,
  setBillingAddonAction,
  setReportsAddonAction,
  setStatusAction,
  switchOnAddressAction,
  updateDetailsAction,
  type AdminFormState,
} from "@/app/admin/(panel)/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { ADDONS, PLANS, PLAN_LIST, formatLimit } from "@/lib/plans";
import { cn, formatGigabytes, formatPeso } from "@/lib/utils";
import type { ClinicStatus, PlanTier } from "@/types/database";

const initial: AdminFormState = { status: "idle" };
const GIB = 1024 ** 3;

function Feedback({ state }: { state: AdminFormState }) {
  if (state.status === "idle") return null;
  return (
    <div aria-live="polite" className="space-y-2 text-sm">
      <p className={state.status === "ok" ? "text-emerald-700" : "text-destructive"}>{state.message}</p>
      {!!state.blockers?.length && (
        <ul className="list-disc space-y-1 pl-5 text-destructive">
          {state.blockers.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
      {!!state.warnings?.length && (
        <ul className="space-y-1">
          {state.warnings.map((item) => (
            <li key={item} className="flex gap-2 text-amber-700">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {item}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------
// Package & limits
// -----------------------------------------------------------------------------

type PackageProps = {
  clinicId: string;
  tier: PlanTier;
  maxDoctors: number;
  maxStaff: number;
  quotaBytes: number;
  driveSync: boolean;
};

export function PackageForm(props: PackageProps) {
  const [state, action, pending] = useActionState(changePackageAction, initial);
  const [tier, setTier] = useState<PlanTier>(props.tier);
  const plan = PLANS[tier];
  const customised =
    props.maxDoctors !== PLANS[props.tier].maxDoctors ||
    props.maxStaff !== PLANS[props.tier].maxStaff ||
    props.quotaBytes !== PLANS[props.tier].storageQuotaBytes;
  const [override, setOverride] = useState(customised);
  const [drive, setDrive] = useState(props.driveSync);

  function pick(next: PlanTier) {
    setTier(next);
    if (next === "A") setDrive(false);
    else if (props.tier === "A") setDrive(true);
  }

  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="clinicId" value={props.clinicId} />
      <div className="grid gap-3 sm:grid-cols-3">
        {PLAN_LIST.map((item) => (
          <label
            key={item.tier}
            className={cn(
              "cursor-pointer rounded-xl border p-3 text-sm has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50",
              tier === item.tier && "border-primary ring-1 ring-primary",
            )}
          >
            <input
              type="radio"
              name="tier"
              value={item.tier}
              checked={tier === item.tier}
              onChange={() => pick(item.tier)}
              className="sr-only"
            />
            <span className="flex items-center justify-between gap-2 font-semibold">
              Package {item.tier}
              {props.tier === item.tier && <Badge variant="outline">Current</Badge>}
            </span>
            <span className="block text-muted-foreground">
              {item.name} · {formatPeso(item.launchPricePhp)}/mo
            </span>
          </label>
        ))}
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="driveSync" checked={drive && tier !== "A"} disabled={tier === "A"} onChange={(e) => setDrive(e.target.checked)} />
        Google Drive backup {tier === "A" ? "(not in Package A)" : tier === "C" ? "(real-time sync)" : "(daily backup)"}
      </label>

      <div className="space-y-3 rounded-lg border bg-muted/30 p-4">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" name="override" checked={override} onChange={(e) => setOverride(e.target.checked)} />
          Override package limits for this clinic
        </label>
        {override ? (
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="maxDoctors">Doctor seats</Label>
              <Input id="maxDoctors" name="maxDoctors" type="number" min={0} max={999} defaultValue={props.maxDoctors} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="maxStaff">Staff seats</Label>
              <Input id="maxStaff" name="maxStaff" type="number" min={0} max={999} defaultValue={props.maxStaff} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="quotaGb">Storage quota (GB)</Label>
              <Input
                id="quotaGb"
                name="quotaGb"
                type="number"
                min={1}
                max={10000}
                step="0.5"
                defaultValue={Math.round((props.quotaBytes / GIB) * 10) / 10}
              />
            </div>
            <p className="text-xs text-muted-foreground sm:col-span-3">999 seats shows as Unlimited.</p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Package {tier} defaults: {formatLimit(plan.maxDoctors)} doctor{plan.maxDoctors === 1 ? "" : "s"}, {formatLimit(plan.maxStaff)} staff,{" "}
            {formatGigabytes(plan.storageQuotaBytes)} storage, {plan.branches}.
          </p>
        )}
      </div>

      <Feedback state={state} />
      <Button type="submit" disabled={pending}>
        {pending && <Loader2 className="animate-spin" aria-hidden />}
        Save package
      </Button>
    </form>
  );
}

// -----------------------------------------------------------------------------
// Details
// -----------------------------------------------------------------------------

export function DetailsForm({ clinicId, name, customDomain, tier }: { clinicId: string; name: string; customDomain: string | null; tier: PlanTier }) {
  const [state, action, pending] = useActionState(updateDetailsAction, initial);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="clinicId" value={clinicId} />
      <div className="space-y-1.5">
        <Label htmlFor="detail-name">Clinic name</Label>
        <Input id="detail-name" name="name" defaultValue={name} required maxLength={120} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="detail-domain">Custom domain</Label>
        <Input id="detail-domain" name="customDomain" defaultValue={customDomain ?? ""} placeholder="www.clinic.ph" />
        <p className="text-xs text-muted-foreground">
          {tier === "A"
            ? "Custom domains are part of Package B and C."
            : "Add the domain as a Cloudflare for SaaS custom hostname too, then point the clinic's DNS at it."}
        </p>
      </div>
      <Feedback state={state} />
      <Button type="submit" variant="outline" disabled={pending}>
        {pending && <Loader2 className="animate-spin" aria-hidden />}
        Save details
      </Button>
    </form>
  );
}

// -----------------------------------------------------------------------------
// Status
// -----------------------------------------------------------------------------

// -----------------------------------------------------------------------------
// Confirmations & reminders (SMS add-on)
// -----------------------------------------------------------------------------

type Preview = Extract<Awaited<ReturnType<typeof previewRemindersAction>>, { ok: true }>["preview"];

export function MessagingControl({ clinicId, credits }: { clinicId: string; credits: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [delta, setDelta] = useState("");
  const [note, setNote] = useState("");
  const [state, formAction, saving] = useActionState(async (prev: AdminFormState, form: FormData) => {
    const next = await adjustSmsCreditsAction(prev, form);
    if (next.status === "ok") {
      setDelta("");
      setNote("");
      setPreview(null);
      router.refresh();
    }
    return next;
  }, initial);

  function loadPreview() {
    startTransition(async () => {
      const result = await previewRemindersAction(clinicId);
      if (result.ok) {
        setPreview(result.preview);
        setPreviewError(null);
      } else setPreviewError(result.message);
    });
  }

  return (
    <div className="space-y-4">
      <ul className="space-y-1.5 text-sm">
        <li className="flex items-center gap-2">
          <Mail className="size-4 text-muted-foreground" aria-hidden /> Email confirmation + day-before reminder
          <Badge variant="secondary">Free, all packages</Badge>
        </li>
        <li className="flex items-center gap-2">
          <MessageSquareText className="size-4 text-muted-foreground" aria-hidden /> SMS confirmation + reminder
          <Badge variant={credits > 0 ? "default" : "outline"}>
            {credits > 0 ? `${credits.toLocaleString("en-PH")} credits` : "No credits"}
          </Badge>
        </li>
      </ul>
      <form action={formAction} className="space-y-2 rounded-lg border bg-muted/30 p-3">
        <input type="hidden" name="clinicId" value={clinicId} />
        <p className="text-sm font-medium">Adjust credits</p>
        <div className="grid gap-2 sm:grid-cols-[7rem_1fr]">
          <div className="space-y-1">
            <Label htmlFor="sms-delta" className="text-xs">
              Credits (+/-)
            </Label>
            <Input id="sms-delta" name="delta" inputMode="numeric" placeholder="100" value={delta} onChange={(e) => setDelta(e.target.value)} required />
          </div>
          <div className="space-y-1">
            <Label htmlFor="sms-note" className="text-xs">
              Reason
            </Label>
            <Input id="sms-note" name="note" maxLength={200} placeholder="Goodwill after outage" value={note} onChange={(e) => setNote(e.target.value)} required />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Paid top-ups go through Apply an add-on (SMS Top-Up). Use this only for corrections; it is logged.
        </p>
        <Button type="submit" size="sm" variant="outline" disabled={saving}>
          {saving ? <Loader2 className="animate-spin" aria-hidden /> : <MessageSquareText aria-hidden />}
          Save adjustment
        </Button>
        <Feedback state={state} />
      </form>
      <Button variant="ghost" onClick={loadPreview} disabled={pending}>
        <BellRing aria-hidden /> Preview tomorrow&apos;s reminders
      </Button>
      {previewError && <p className="text-sm text-destructive">{previewError}</p>}
      {preview && (
        <div className="space-y-2 rounded-lg border border-dashed p-3 text-sm">
          <p className="font-medium">
            Reminders for {preview.day}:{" "}
            {preview.due === null ? "demo mode, no stored bookings" : `${preview.due} due at 6 PM tonight`}
          </p>
          {preview.sampleSms ? (
            <p className="rounded-md bg-muted px-3 py-2 text-[13px]">
              <span className="font-semibold">SMS:</span> {preview.sampleSms}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">No SMS: the clinic has no credits.</p>
          )}
          <p className="rounded-md bg-muted px-3 py-2 text-[13px]">
            <span className="font-semibold">Email subject:</span> {preview.sampleEmailSubject}
          </p>
          <p className="text-xs text-muted-foreground">
            {preview.live.email || preview.live.sms
              ? `Live sending: ${[preview.live.email && "email", preview.live.sms && "SMS"].filter(Boolean).join(" and ")}.`
              : "No provider keys set, so nothing is sent yet."}
          </p>
        </div>
      )}
    </div>
  );
}

export function ReportsAddonControl({
  clinicId,
  tier,
  enabled,
}: {
  clinicId: string;
  tier: PlanTier;
  enabled: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState<AdminFormState>(initial);
  const included = ADDONS.reports.includedIn.includes(tier);

  function toggle(next: boolean) {
    startTransition(async () => {
      setState(await setReportsAddonAction(clinicId, next));
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <BarChart3 className="size-4 text-muted-foreground" aria-hidden /> Reports (visits, no-shows, waiting times,
        doctors, branches, HMO mix)
        {included ? (
          <Badge variant="secondary">Included in Package {tier}</Badge>
        ) : (
          <Badge variant={enabled ? "default" : "outline"}>
            {enabled ? "Add-on on" : "Add-on off"} · {ADDONS.reports.priceLabel}
          </Badge>
        )}
      </p>
      {!included && (
        <Button variant={enabled ? "outline" : "default"} onClick={() => toggle(!enabled)} disabled={pending}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <BarChart3 aria-hidden />}
          {enabled ? "Turn off Reports add-on" : "Turn on Reports add-on"}
        </Button>
      )}
      <Feedback state={state} />
    </div>
  );
}

export function BillingAddonControl({ clinicId, tier, enabled }: { clinicId: string; tier: PlanTier; enabled: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState<AdminFormState>(initial);
  const included = ADDONS.billing.includedIn.includes(tier);

  function toggle(next: boolean) {
    startTransition(async () => {
      setState(await setBillingAddonAction(clinicId, next));
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <Receipt className="size-4 text-muted-foreground" aria-hidden /> Billing log (visit bills, Senior/PWD 20%, HMO
        claims)
        {included ? (
          <Badge variant="secondary">Included in Package {tier}</Badge>
        ) : (
          <Badge variant={enabled ? "default" : "outline"}>
            {enabled ? "Add-on on" : "Add-on off"} · {ADDONS.billing.priceLabel}
          </Badge>
        )}
      </p>
      {!included && (
        <Button variant={enabled ? "outline" : "default"} onClick={() => toggle(!enabled)} disabled={pending}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Receipt aria-hidden />}
          {enabled ? "Turn off Billing add-on" : "Turn on Billing add-on"}
        </Button>
      )}
      <Feedback state={state} />
    </div>
  );
}

export function StatusControl({ clinicId, status }: { clinicId: string; status: ClinicStatus }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [state, setState] = useState<AdminFormState>(initial);

  function run(next: ClinicStatus) {
    startTransition(async () => {
      setState(await setStatusAction(clinicId, next));
      setConfirming(false);
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      {status === "active" ? (
        confirming ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="destructive" onClick={() => run("suspended")} disabled={pending}>
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : <PauseCircle aria-hidden />}
              Yes, suspend
            </Button>
            <Button variant="ghost" onClick={() => setConfirming(false)} disabled={pending}>
              Cancel
            </Button>
          </div>
        ) : (
          <Button variant="outline" onClick={() => setConfirming(true)}>
            <PauseCircle aria-hidden /> Suspend clinic
          </Button>
        )
      ) : (
        <Button onClick={() => run("active")} disabled={pending}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <PlayCircle aria-hidden />}
          Reactivate clinic
        </Button>
      )}
      <Feedback state={state} />
    </div>
  );
}

/** Adds the Cloudflare route for <slug>.veltysolutions.com if sign-up or creation could not. */
export function WebAddressControl({ clinicId }: { clinicId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState<AdminFormState>(initial);

  return (
    <div className="space-y-2">
      <Button
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setState(await switchOnAddressAction(clinicId));
            router.refresh();
          })
        }
      >
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Globe aria-hidden />}
        Switch on web address
      </Button>
      <Feedback state={state} />
    </div>
  );
}

/** 021: free-trial clinics get Convert / Extend instead of Suspend / Reactivate. */
export function TrialControl({ clinicId, tier }: { clinicId: string; tier: PlanTier }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [paidTier, setPaidTier] = useState<PlanTier>(tier);
  const [state, setState] = useState<AdminFormState>(initial);

  function run(task: () => Promise<AdminFormState>) {
    startTransition(async () => {
      setState(await task());
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="grid gap-1.5">
          <Label htmlFor="paid-tier">Paid package</Label>
          <NativeSelect id="paid-tier" value={paidTier} onChange={(event) => setPaidTier(event.target.value as PlanTier)}>
            {PLAN_LIST.map((plan) => (
              <option key={plan.tier} value={plan.tier}>
                Package {plan.tier} · {plan.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <Button onClick={() => run(() => convertTrialAction(clinicId, paidTier))} disabled={pending}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <BadgeCheck aria-hidden />}
          Convert to paid
        </Button>
        <Button variant="outline" onClick={() => run(() => extendTrialAction(clinicId))} disabled={pending}>
          <CalendarPlus aria-hidden /> Extend 7 days
        </Button>
      </div>
      <Feedback state={state} />
    </div>
  );
}

// -----------------------------------------------------------------------------
// Members
// -----------------------------------------------------------------------------

export function AdminInviteForm({ clinicId }: { clinicId: string }) {
  const [state, action, pending] = useActionState(adminInviteAction, initial);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="clinicId" value={clinicId} />
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input name="email" type="email" required placeholder="name@clinic.ph" aria-label="Email" className="sm:flex-1" />
        <NativeSelect name="role" defaultValue="owner" aria-label="Role" className="sm:w-40">
          <option value="owner">Owner</option>
          <option value="doctor">Doctor</option>
          <option value="secretary">Front desk</option>
        </NativeSelect>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          Invite
        </Button>
      </div>
      <Feedback state={state} />
    </form>
  );
}

export function MemberToggle({ clinicId, memberId, active }: { clinicId: string; memberId: string; active: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState<AdminFormState>(initial);
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setState(await adminMemberActiveAction(clinicId, memberId, !active));
            router.refresh();
          })
        }
      >
        {pending && <Loader2 className="animate-spin" aria-hidden />}
        {active ? "Deactivate" : "Reactivate"}
      </Button>
      {state.status === "error" && <p className="max-w-64 text-right text-xs text-destructive">{state.message}</p>}
    </div>
  );
}
