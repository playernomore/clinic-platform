"use client";

import { useActionState, useState } from "react";
import { Loader2 } from "lucide-react";

import {
  addLeadNoteAction,
  createLeadAction,
  updateLeadAction,
  type LeadFormState,
} from "@/app/admin/(panel)/leads/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { SPECIALTIES } from "@/lib/marketing/constants";
import { PLAN_LIST } from "@/lib/plans";
import type { LeadStatus, PlanTier } from "@/types/database";

const initial: LeadFormState = { status: "idle" };

const STATUS_OPTIONS: { value: LeadStatus; label: string }[] = [
  { value: "new", label: "New" },
  { value: "contacted", label: "Contacted" },
  { value: "demo_scheduled", label: "Demo scheduled" },
  { value: "demo_done", label: "Demo done" },
  { value: "won", label: "Won" },
  { value: "lost", label: "Lost" },
];

function Message({ state }: { state: LeadFormState }) {
  if (state.status === "idle" || !state.message) return null;
  return (
    <p
      key={state.at}
      role={state.status === "error" ? "alert" : "status"}
      className={state.status === "error" ? "text-sm text-destructive" : "text-sm text-emerald-700"}
    >
      {state.message}
    </p>
  );
}

function TierSelect({ value, onChange }: { value?: PlanTier | null; onChange?: (tier: PlanTier | null) => void }) {
  const controlled = onChange
    ? { value: value ?? "", onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onChange((e.target.value || null) as PlanTier | null) }
    : { defaultValue: "" };
  return (
    <NativeSelect id="tier" name="tier" {...controlled}>
      <option value="">Not decided</option>
      {PLAN_LIST.map((plan) => (
        <option key={plan.tier} value={plan.tier}>
          Package {plan.tier}: {plan.name}
        </option>
      ))}
    </NativeSelect>
  );
}

export function NewLeadForm() {
  const [state, action, pending] = useActionState(createLeadAction, initial);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      <Field id="name" label="Contact name">
        <Input id="name" name="name" required maxLength={100} placeholder="Dra. Liza Manalo" />
      </Field>
      <Field id="clinic" label="Clinic name">
        <Input id="clinic" name="clinic" required maxLength={120} placeholder="Manalo OB-GYN Clinic" />
      </Field>
      <Field id="specialty" label="Specialty">
        <NativeSelect id="specialty" name="specialty" defaultValue="">
          <option value="">Not sure</option>
          {SPECIALTIES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="city" label="City / municipality">
        <Input id="city" name="city" maxLength={80} placeholder="Angeles City" />
      </Field>
      <Field id="mobile" label="Mobile number">
        <Input id="mobile" name="mobile" type="tel" inputMode="tel" placeholder="0917 123 4567" />
      </Field>
      <Field id="email" label="Email (optional)">
        <Input id="email" name="email" type="email" />
      </Field>
      <Field id="doctors" label="Doctors (optional)">
        <Input id="doctors" name="doctors" inputMode="numeric" />
      </Field>
      <Field id="branches" label="Branches (optional)">
        <Input id="branches" name="branches" inputMode="numeric" />
      </Field>
      <Field id="tier" label="Likely package">
        <TierSelect />
      </Field>
      <div className="sm:col-span-2">
        <Field id="message" label="How did they reach us? Anything to know?">
          <Textarea id="message" name="message" rows={3} maxLength={1000} placeholder="Referral from Dr. Santos, messaged our Facebook page" />
        </Field>
      </div>
      <div className="space-y-2 sm:col-span-2">
        <Message state={state} />
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          Add lead
        </Button>
      </div>
    </form>
  );
}

export function LeadUpdateForm({
  leadId,
  status,
  tier,
  followUp,
  lostReason,
}: {
  leadId: string;
  status: LeadStatus;
  tier: PlanTier | null;
  followUp: string | null;
  lostReason: string | null;
}) {
  const [state, action, pending] = useActionState(updateLeadAction, initial);
  // Controlled, because React resets uncontrolled fields after a form action.
  const [current, setCurrent] = useState<LeadStatus>(status);
  const [likely, setLikely] = useState<PlanTier | null>(tier);
  const [date, setDate] = useState(followUp ?? "");
  const [reason, setReason] = useState(lostReason ?? "");
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="leadId" value={leadId} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="status" label="Status">
          <NativeSelect
            id="status"
            name="status"
            value={current}
            onChange={(event) => setCurrent(event.target.value as LeadStatus)}
          >
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="tier" label="Likely package">
          <TierSelect value={likely} onChange={setLikely} />
        </Field>
        <Field id="followUp" label="Next follow-up">
          <Input id="followUp" name="followUp" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      {current === "lost" && (
        <Field id="lostReason" label="Why was it lost?">
          <Input
            id="lostReason"
            name="lostReason"
            maxLength={200}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Price, timing, chose another system…"
          />
        </Field>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          Save
        </Button>
        <Message state={state} />
      </div>
    </form>
  );
}

export function LeadNoteForm({ leadId }: { leadId: string }) {
  const [state, action, pending] = useActionState(addLeadNoteAction, initial);
  return (
    <form action={action} className="space-y-3" key={state.status === "ok" ? state.at : "note"}>
      <input type="hidden" name="leadId" value={leadId} />
      <Label htmlFor="body" className="sr-only">
        New note
      </Label>
      <Textarea
        id="body"
        name="body"
        rows={3}
        maxLength={2000}
        required
        placeholder="Called, no answer. Will try again Monday 10 AM."
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="outline" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          Add note
        </Button>
        <Message state={state} />
      </div>
    </form>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}
