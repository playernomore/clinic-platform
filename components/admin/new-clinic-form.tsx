"use client";

import { useActionState, useState } from "react";
import { Loader2 } from "lucide-react";

import { createClinicAction, type AdminFormState } from "@/app/admin/(panel)/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PLAN_LIST, formatLimit } from "@/lib/plans";
import { slugify } from "@/lib/theme";
import { cn, formatGigabytes, formatPeso } from "@/lib/utils";
import type { PlanTier } from "@/types/database";

const initial: AdminFormState = { status: "idle" };

/** Details carried over from a sales lead ("Convert to clinic"). */
export type ClinicPrefill = {
  leadId: string;
  name: string;
  specialty: string | null;
  city: string | null;
  email: string | null;
  tier: PlanTier | null;
};

export function NewClinicForm({ rootDomain, prefill }: { rootDomain: string; prefill?: ClinicPrefill | null }) {
  const [state, action, pending] = useActionState(createClinicAction, initial);
  const [name, setName] = useState(prefill?.name ?? "");
  const [slug, setSlug] = useState(prefill ? slugify(prefill.name) : "");
  const [slugEdited, setSlugEdited] = useState(false);
  const [tier, setTier] = useState<PlanTier>(prefill?.tier ?? "A");

  return (
    <form action={action} className="space-y-8">
      {prefill && <input type="hidden" name="leadId" value={prefill.leadId} />}
      <fieldset className="min-w-0 space-y-4">
        <legend className="text-lg font-semibold">Clinic</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="name">Clinic name</Label>
            <Input
              id="name"
              name="name"
              required
              maxLength={120}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (!slugEdited) setSlug(slugify(event.target.value));
              }}
              placeholder="Dela Cruz Dental Clinic"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="slug">Web address</Label>
            <div className="flex items-center rounded-md border focus-within:ring-[3px] focus-within:ring-ring/50">
              <input
                id="slug"
                name="slug"
                required
                maxLength={63}
                value={slug}
                onChange={(event) => {
                  setSlugEdited(true);
                  setSlug(event.target.value.toLowerCase());
                }}
                className="h-9 min-w-0 flex-1 rounded-l-md bg-transparent px-3 text-base outline-none md:text-sm"
                aria-describedby="slug-suffix"
              />
              <span id="slug-suffix" className="shrink-0 px-3 text-sm text-muted-foreground">
                .{rootDomain}
              </span>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="customDomain">Custom domain (Package B/C, optional)</Label>
            <Input id="customDomain" name="customDomain" disabled={tier === "A"} placeholder="www.delacruzdental.ph" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="specialty">Specialty (optional)</Label>
            <Input id="specialty" name="specialty" maxLength={80} placeholder="Dentistry" defaultValue={prefill?.specialty ?? ""} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="city">City (optional)</Label>
            <Input id="city" name="city" maxLength={80} placeholder="San Fernando, Pampanga" defaultValue={prefill?.city ?? ""} />
          </div>
        </div>
      </fieldset>

      <fieldset className="min-w-0 space-y-3">
        <legend className="text-lg font-semibold">Package</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          {PLAN_LIST.map((plan) => (
            <label
              key={plan.tier}
              className={cn(
                "cursor-pointer rounded-xl border bg-background p-4 transition-colors has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50",
                tier === plan.tier && "border-primary ring-1 ring-primary",
              )}
            >
              <input
                type="radio"
                name="tier"
                value={plan.tier}
                checked={tier === plan.tier}
                onChange={() => setTier(plan.tier)}
                className="sr-only"
              />
              <p className="font-semibold">
                Package {plan.tier} · {plan.name}
              </p>
              <p className="text-sm text-muted-foreground">
                {formatPeso(plan.launchPricePhp)}/mo launch · {plan.term}
              </p>
              <p className="mt-2 text-sm">
                {formatLimit(plan.maxDoctors)} doctor{plan.maxDoctors === 1 ? "" : "s"}, {formatLimit(plan.maxStaff)} staff,{" "}
                {plan.branches}, {formatGigabytes(plan.storageQuotaBytes)}
              </p>
            </label>
          ))}
        </div>
        <p className="text-sm text-muted-foreground">
          Limits start at the package defaults. You can override them on the clinic page afterwards.
        </p>
      </fieldset>

      <fieldset className="min-w-0 space-y-4">
        <legend className="text-lg font-semibold">Owner</legend>
        <div className="max-w-md space-y-2">
          <Label htmlFor="ownerEmail">Owner email</Label>
          <Input
            id="ownerEmail"
            name="ownerEmail"
            type="email"
            required
            placeholder="owner@clinic.ph"
            defaultValue={prefill?.email ?? ""}
          />
          <p className="text-sm text-muted-foreground">
            They get an email invite to set a password, then manage the website and staff from Settings.
          </p>
        </div>
      </fieldset>

      {state.status === "error" && (
        <p role="alert" className="text-sm text-destructive">
          {state.message}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending && <Loader2 className="animate-spin" aria-hidden />}
        Create clinic
      </Button>
    </form>
  );
}
