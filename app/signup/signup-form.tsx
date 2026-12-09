"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { Check, LoaderCircle } from "lucide-react";

import { Turnstile } from "@/components/site/turnstile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { SPECIALTIES } from "@/lib/marketing/constants";
import { PLAN_LIST } from "@/lib/plans";
import { SIGNUP_TURNSTILE_ACTION } from "@/lib/signup/constants";
import { suggestSlug } from "@/lib/signup/validate";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/password";
import { cn } from "@/lib/utils";
import type { PlanTier } from "@/types/database";

import { type SignupState, checkSlug, startTrial } from "./actions";

type FormState = SignupState & { attempt: number };
const initialState: FormState = { status: "idle", attempt: 0 };

// Counts submits, so the single-use Turnstile widget remounts after each one.
async function submit(prev: FormState, formData: FormData): Promise<FormState> {
  return { ...(await startTrial(prev, formData)), attempt: prev.attempt + 1 };
}

type Fields = {
  clinic: string;
  slug: string;
  specialty: string;
  city: string;
  name: string;
  email: string;
  mobile: string;
  password: string;
};

const EMPTY: Fields = { clinic: "", slug: "", specialty: "", city: "", name: "", email: "", mobile: "", password: "" };

export function SignupForm({
  turnstileSiteKey,
  rootDomain,
  initialTier,
}: {
  turnstileSiteKey: string | null;
  rootDomain: string;
  initialTier: PlanTier;
}) {
  const [state, formAction, pending] = useActionState(submit, initialState);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [tier, setTier] = useState<PlanTier>(initialTier);
  // Controlled fields: React resets uncontrolled inputs after a form action.
  const [fields, setFields] = useState<Fields>(EMPTY);
  const [slugEdited, setSlugEdited] = useState(false);
  const [agree, setAgree] = useState(false);
  const [slugCheck, setSlugCheck] = useState<{ slug: string; ok: boolean; message: string | null } | null>(null);

  // Set on the client only, so the server render and hydration agree.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setStartedAt(Date.now()), []);

  const slug = fields.slug;
  useEffect(() => {
    if (slug.length < 3) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const result = await checkSlug(slug);
      if (!cancelled) setSlugCheck({ slug, ...result });
    }, 450);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [slug]);

  const set = (key: keyof Fields) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const value = event.target.value;
    setFields((prev) => {
      const next = { ...prev, [key]: value };
      if (key === "clinic" && !slugEdited) next.slug = suggestSlug(value);
      return next;
    });
  };

  const errors = state.status === "error" ? state.fieldErrors : {};
  const liveSlug = slugCheck && slugCheck.slug === slug ? slugCheck : null;
  const slugError = errors.slug ?? (liveSlug && !liveSlug.ok ? liveSlug.message : null);

  return (
    <form action={formAction} className="relative grid gap-5" noValidate>
      <input type="hidden" name="startedAt" value={startedAt ?? ""} />
      <input type="hidden" name="tier" value={tier} />
      <div aria-hidden className="pointer-events-none absolute -left-[9999px] h-px w-px overflow-hidden opacity-0">
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
        </label>
      </div>

      <fieldset className="grid min-w-0 gap-2">
        <legend className="mb-2 text-sm font-medium">Package to try</legend>
        <div role="radiogroup" className="grid gap-2 sm:grid-cols-3">
          {PLAN_LIST.map((plan) => {
            const selected = plan.tier === tier;
            return (
              <button
                key={plan.tier}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setTier(plan.tier)}
                className={cn(
                  "relative rounded-lg border p-3 text-left text-sm transition-colors",
                  selected ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted/60",
                )}
              >
                {selected && <Check className="absolute top-2 right-2 size-4 text-primary" aria-hidden />}
                <span className="block text-xs text-muted-foreground">Package {plan.tier}</span>
                <span className="block font-medium">{plan.name}</span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  {plan.maxDoctors >= 999 ? "Unlimited doctors" : `${plan.maxDoctors} doctor${plan.maxDoctors === 1 ? "" : "s"}`}
                  {" · "}
                  {plan.branches}
                </span>
              </button>
            );
          })}
        </div>
        {errors.tier && <FieldError>{errors.tier}</FieldError>}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="clinic" label="Clinic name" error={errors.clinic} className="sm:col-span-2">
          <Input id="clinic" name="clinic" value={fields.clinic} onChange={set("clinic")} maxLength={120} autoComplete="organization" required />
        </Field>
        <Field
          id="slug"
          label="Clinic web address"
          error={slugError ?? undefined}
          hint={
            liveSlug?.ok && !errors.slug ? (
              <span className="text-emerald-700">Available</span>
            ) : (
              "Lowercase letters, numbers and dashes."
            )
          }
          className="sm:col-span-2"
        >
          <div className="flex min-w-0 items-center rounded-md border focus-within:ring-2 focus-within:ring-ring/50">
            <Input
              id="slug"
              name="slug"
              value={fields.slug}
              onChange={(event) => {
                setSlugEdited(true);
                setFields((prev) => ({ ...prev, slug: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") }));
              }}
              maxLength={63}
              className="min-w-0 border-0 shadow-none focus-visible:ring-0"
              autoCapitalize="none"
              spellCheck={false}
              required
            />
            <span className="shrink-0 pr-3 text-sm text-muted-foreground">.{rootDomain}</span>
          </div>
        </Field>
        <Field id="specialty" label="Specialty" error={errors.specialty}>
          <NativeSelect id="specialty" name="specialty" value={fields.specialty} onChange={set("specialty")} required>
            <option value="" disabled>
              Choose…
            </option>
            {SPECIALTIES.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="city" label="City or municipality" error={errors.city}>
          <Input id="city" name="city" value={fields.city} onChange={set("city")} maxLength={80} autoComplete="address-level2" required />
        </Field>
        <Field id="name" label="Your name" error={errors.name}>
          <Input id="name" name="name" value={fields.name} onChange={set("name")} maxLength={100} autoComplete="name" required />
        </Field>
        <Field id="mobile" label="Mobile number" error={errors.mobile}>
          <Input
            id="mobile"
            name="mobile"
            type="tel"
            inputMode="tel"
            value={fields.mobile}
            onChange={set("mobile")}
            placeholder="0917 123 4567"
            autoComplete="tel"
            required
          />
        </Field>
        <Field id="email" label="Email" error={errors.email}>
          <Input id="email" name="email" type="email" value={fields.email} onChange={set("email")} autoComplete="email" required />
        </Field>
        <Field id="password" label="Password" error={errors.password} hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}>
          <Input
            id="password"
            name="password"
            type="password"
            value={fields.password}
            onChange={set("password")}
            autoComplete="new-password"
            minLength={MIN_PASSWORD_LENGTH}
            required
          />
        </Field>
      </div>

      <div className="grid gap-1">
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            name="agree"
            checked={agree}
            onChange={(event) => setAgree(event.target.checked)}
            className="mt-0.5 size-4 accent-primary"
          />
          <span className="text-muted-foreground">
            I am the clinic owner or allowed to sign up for the clinic, and I agree that VELTY Solutions may contact me
            about this trial. Patient data stays in my clinic&apos;s account under the Data Privacy Act (RA 10173).
          </span>
        </label>
        {errors.agree && <FieldError>{errors.agree}</FieldError>}
      </div>

      {turnstileSiteKey && <Turnstile key={state.attempt} siteKey={turnstileSiteKey} action={SIGNUP_TURNSTILE_ACTION} />}
      {state.status === "error" && (
        <p role="alert" className="text-sm text-destructive">
          {state.message}
          {errors.email?.includes("Sign in") && (
            <>
              {" "}
              <Link href="/login" className="font-medium underline underline-offset-4">
                Go to sign in
              </Link>
            </>
          )}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
        {pending ? "Creating your clinic…" : "Start my 14-day free trial"}
      </Button>
      <p className="text-center text-xs text-muted-foreground">No credit card needed. Nothing is charged when the trial ends.</p>
    </form>
  );
}

function Field({
  id,
  label,
  error,
  hint,
  className,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("grid min-w-0 content-start gap-2", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? <FieldError>{error}</FieldError> : hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function FieldError({ children }: { children: React.ReactNode }) {
  return <p className="text-xs text-destructive">{children}</p>;
}
