"use client";

import { useActionState, useEffect, useState } from "react";
import { CalendarCheck, CircleCheck, LoaderCircle } from "lucide-react";

import { Turnstile } from "@/components/site/turnstile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { type DemoRequestState, requestDemo } from "@/lib/marketing/actions";
import { DEMO_TURNSTILE_ACTION, SPECIALTIES } from "@/lib/marketing/constants";
import { PLAN_LIST } from "@/lib/plans";

type FormState = DemoRequestState & { attempt: number };

const initialState: FormState = { status: "idle", attempt: 0 };

// Counts submits, so the single-use Turnstile widget remounts after each one.
async function submit(prev: FormState, formData: FormData): Promise<FormState> {
  return { ...(await requestDemo(prev, formData)), attempt: prev.attempt + 1 };
}

export function DemoRequestForm({ turnstileSiteKey }: { turnstileSiteKey: string | null }) {
  const [state, formAction, pending] = useActionState(submit, initialState);
  const [startedAt, setStartedAt] = useState<number | null>(null);

  // Set on the client only, so the server render and hydration agree.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setStartedAt(Date.now()), []);

  if (state.status === "sent") {
    return (
      <div role="status" className="rounded-2xl border border-teal-200 bg-teal-50 p-8 text-center">
        <CircleCheck className="mx-auto size-10 text-teal-600" aria-hidden />
        <h3 className="mt-4 text-xl font-semibold">Thank you! We&apos;ll be in touch.</h3>
        <p className="mt-2 text-muted-foreground">
          Our team will call or message you within one business day to set up a walkthrough for {state.clinic}.
        </p>
        {!state.delivered && (
          <p className="mt-4 text-xs text-muted-foreground">
            Demo mode: this request was checked but not sent anywhere.
          </p>
        )}
      </div>
    );
  }

  const errors = state.status === "error" ? state.fieldErrors : {};

  return (
    <form action={formAction} className="relative grid gap-4 sm:grid-cols-2" noValidate>
      <input type="hidden" name="startedAt" value={startedAt ?? ""} />
      <div aria-hidden className="pointer-events-none absolute -left-[9999px] h-px w-px overflow-hidden opacity-0">
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
        </label>
      </div>

      <Field id="name" label="Your name" error={errors.name}>
        <Input id="name" name="name" autoComplete="name" required aria-invalid={!!errors.name} />
      </Field>
      <Field id="clinic" label="Clinic name" error={errors.clinic}>
        <Input id="clinic" name="clinic" autoComplete="organization" required aria-invalid={!!errors.clinic} />
      </Field>
      <Field id="specialty" label="Specialty" error={errors.specialty}>
        <NativeSelect id="specialty" name="specialty" defaultValue="" required aria-invalid={!!errors.specialty}>
          <option value="" disabled>
            Choose one
          </option>
          {SPECIALTIES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="city" label="City / municipality" error={errors.city}>
        <Input id="city" name="city" autoComplete="address-level2" required aria-invalid={!!errors.city} />
      </Field>
      <Field id="mobile" label="Mobile number" error={errors.mobile}>
        <Input
          id="mobile"
          name="mobile"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="0917 123 4567"
          required
          aria-invalid={!!errors.mobile}
        />
      </Field>
      <Field id="email" label="Email (optional)" error={errors.email}>
        <Input id="email" name="email" type="email" autoComplete="email" aria-invalid={!!errors.email} />
      </Field>
      <Field id="pkg" label="Package you're interested in" error={errors.pkg}>
        <NativeSelect id="pkg" name="pkg" defaultValue="unsure">
          <option value="unsure">Not sure yet</option>
          {PLAN_LIST.map((plan) => (
            <option key={plan.tier} value={plan.tier}>
              Package {plan.tier}: {plan.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="branches" label="Number of branches (optional)" error={errors.branches}>
        <Input id="branches" name="branches" inputMode="numeric" aria-invalid={!!errors.branches} />
      </Field>
      <div className="sm:col-span-2">
        <Field id="message" label="Anything we should know? (optional)" error={errors.message}>
          <Textarea
            id="message"
            name="message"
            rows={3}
            maxLength={1000}
            placeholder="e.g. we still use a paper logbook, 2 doctors, we accept Maxicare and Intellicare"
          />
        </Field>
      </div>

      <div className="space-y-3 sm:col-span-2">
        {turnstileSiteKey && <Turnstile key={state.attempt} siteKey={turnstileSiteKey} action={DEMO_TURNSTILE_ACTION} />}
        {state.status === "error" && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {state.message}
          </p>
        )}
        <Button type="submit" size="lg" disabled={pending} className="w-full bg-teal-600 hover:bg-teal-700 sm:w-auto">
          {pending ? (
            <LoaderCircle className="size-4 animate-spin" aria-hidden />
          ) : (
            <CalendarCheck className="size-4" aria-hidden />
          )}
          Book my free demo
        </Button>
        <p className="text-xs text-muted-foreground">
          We use these details only to contact you about a demo, as required by the Data Privacy Act (RA 10173).
        </p>
      </div>
    </form>
  );
}

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && <p className="text-xs font-medium text-destructive">{error}</p>}
    </div>
  );
}
