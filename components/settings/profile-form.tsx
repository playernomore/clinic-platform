"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera, Loader2, Lock, Save, UserRound } from "lucide-react";

import { saveProfileAction, uploadPhotoAction } from "@/app/app/settings/profile/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export type ProfileFormValues = {
  memberId: string;
  displayName: string;
  contactEmail: string;
  mobile: string;
  homeAddress: string;
  birthday: string;
  hasConsent: boolean;
  hasPhoto: boolean;
  /** Editing your own profile (consent is yours to give) or, as the owner, someone else's. */
  isYou: boolean;
};

/** 033: photo, name and contact details. Address and birthday are owner-only and need consent. */
export function ProfileForm({ values, today }: { values: ProfileFormValues; today: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [photoVersion, setPhotoVersion] = useState(0);
  const [hasPhoto, setHasPhoto] = useState(values.hasPhoto);

  function save(form: FormData) {
    setResult(null);
    startTransition(async () => {
      const outcome = await saveProfileAction(values.memberId, form);
      setResult(outcome);
      if (outcome.ok) router.refresh();
    });
  }

  function upload(file: File) {
    const form = new FormData();
    form.set("photo", file);
    setResult(null);
    startTransition(async () => {
      const outcome = await uploadPhotoAction(values.memberId, form);
      setResult(outcome);
      if (outcome.ok) {
        setHasPhoto(true);
        setPhotoVersion((n) => n + 1);
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-full border bg-muted">
          {hasPhoto ? (
            // eslint-disable-next-line @next/next/no-img-element -- private, same-origin image behind sign-in
            <img src={`/api/staff-photo/${values.memberId}?v=${photoVersion}`} alt="" className="size-full object-cover" />
          ) : (
            <UserRound className="size-8 text-muted-foreground" aria-hidden />
          )}
        </div>
        <div className="space-y-1">
          <Label htmlFor="profile-photo" className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm hover:bg-accent">
            <Camera className="size-4" aria-hidden /> {hasPhoto ? "Change photo" : "Add a photo"}
          </Label>
          <input
            id="profile-photo"
            type="file"
            accept="image/png,image/jpeg"
            className="sr-only"
            disabled={pending}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) upload(file);
              event.target.value = "";
            }}
          />
          <p className="text-xs text-muted-foreground">PNG or JPG, up to 2 MB. Everyone in the clinic sees it.</p>
        </div>
      </div>

      <form action={save} className="space-y-6">
        <fieldset className="grid min-w-0 gap-4 sm:grid-cols-2" disabled={pending}>
          <legend className="mb-2 text-sm font-semibold">Seen by everyone in the clinic</legend>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="profile-name">Name</Label>
            <Input id="profile-name" name="displayName" maxLength={120} defaultValue={values.displayName} placeholder="e.g. Dr. Ana Cruz" />
          </div>
        </fieldset>

        <fieldset className="grid min-w-0 gap-4 sm:grid-cols-2" disabled={pending}>
          <legend className="mb-1 flex items-center gap-2 text-sm font-semibold">
            <Lock className="size-4" aria-hidden /> Private: only the clinic owner and {values.isYou ? "you" : "this person"}
          </legend>
          <p className="text-xs text-muted-foreground sm:col-span-2">Other staff never see these details.</p>
          <div className="space-y-1.5">
            <Label htmlFor="profile-email">Contact email</Label>
            <Input id="profile-email" name="contactEmail" type="email" maxLength={254} defaultValue={values.contactEmail} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="profile-mobile">Mobile</Label>
            <Input id="profile-mobile" name="mobile" inputMode="tel" maxLength={20} defaultValue={values.mobile} placeholder="0917 123 4567" />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="profile-address">Home address</Label>
            <Textarea id="profile-address" name="homeAddress" rows={2} maxLength={300} defaultValue={values.homeAddress} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="profile-birthday">Birthday</Label>
            <Input id="profile-birthday" name="birthday" type="date" max={today} defaultValue={values.birthday} />
          </div>
          <label
            className={cn(
              "flex items-start gap-2 rounded-lg border p-3 text-sm sm:col-span-2",
              values.hasConsent && "border-emerald-200 bg-emerald-50",
            )}
          >
            <input type="checkbox" name="consent" defaultChecked={values.hasConsent} className="mt-1" />
            <span>
              {values.isYou
                ? "I agree that the clinic keeps my home address and birthday for staff records. Only the owner can see them, and I can remove them at any time."
                : "This staff member agreed that the clinic keeps their home address and birthday. Only you and they can see them."}
              <span className="mt-1 block text-xs text-muted-foreground">
                Needed to save an address or birthday (Data Privacy Act, RA 10173). Clearing both removes the consent.
              </span>
            </span>
          </label>
        </fieldset>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />} Save profile
          </Button>
          {result && (
            <p role={result.ok ? "status" : "alert"} className={cn("text-sm", result.ok ? "text-emerald-700" : "text-red-700")}>
              {result.message}
            </p>
          )}
        </div>
      </form>
    </div>
  );
}
