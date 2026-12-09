"use client";

import { useActionState, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ImageUp, Loader2, Save } from "lucide-react";

import {
  saveProfileAction,
  saveRxDetailsAction,
  type DocumentsFormState,
} from "@/app/app/settings/documents/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const initial: DocumentsFormState = { status: "idle" };

function Feedback({ state }: { state: DocumentsFormState | { status: "done"; ok: boolean; message: string } }) {
  if (state.status === "idle") return null;
  return (
    <p aria-live="polite" className={state.ok ? "text-sm text-emerald-700" : "text-sm text-destructive"}>
      {state.message}
    </p>
  );
}

export function RxDetailsForm({ address, phone }: { address: string; phone: string }) {
  const [state, action, pending] = useActionState(saveRxDetailsAction, initial);
  return (
    <form action={action} className="space-y-3">
      <div className="grid gap-1.5">
        <Label htmlFor="rx-address">Clinic address on documents</Label>
        <Input id="rx-address" name="address" defaultValue={address} maxLength={300} placeholder="Unit, street, barangay, city" />
      </div>
      <div className="grid gap-1.5 sm:max-w-xs">
        <Label htmlFor="rx-phone">Contact number on documents</Label>
        <Input id="rx-phone" name="phone" defaultValue={phone} maxLength={60} placeholder="0917 123 4567" />
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />}
        Save letterhead
      </Button>
      <Feedback state={state} />
    </form>
  );
}

type Profile = {
  memberId: string;
  displayName: string;
  prcNumber: string;
  ptrNumber: string;
  s2Number: string;
  specialty: string;
};

export function DoctorProfileForm({ profile }: { profile: Profile }) {
  const [state, action, pending] = useActionState(saveProfileAction, initial);
  const id = profile.memberId;
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="memberId" value={id} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-name`}>Name as printed</Label>
          <Input id={`${id}-name`} name="displayName" defaultValue={profile.displayName} maxLength={120} placeholder="Dra. Maria Santos, MD, FPOGS" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-specialty`}>Specialty</Label>
          <Input id={`${id}-specialty`} name="specialty" defaultValue={profile.specialty} maxLength={80} placeholder="Obstetrics & Gynecology" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-prc`}>PRC license no.</Label>
          <Input id={`${id}-prc`} name="prcNumber" defaultValue={profile.prcNumber} inputMode="numeric" maxLength={10} placeholder="0123456" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-ptr`}>PTR no.</Label>
          <Input id={`${id}-ptr`} name="ptrNumber" defaultValue={profile.ptrNumber} maxLength={30} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-s2`}>S2 license no. (PDEA)</Label>
          <Input id={`${id}-s2`} name="s2Number" defaultValue={profile.s2Number} maxLength={30} placeholder="Needed for dangerous drugs" />
        </div>
      </div>
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />}
        Save details
      </Button>
      <Feedback state={state} />
    </form>
  );
}

/** Uploads a PNG/JPG to /api/branding (route handler, so 2 MB fits). */
export function BrandingUpload({
  kind,
  memberId,
  hasImage,
  label,
  hint,
}: {
  kind: "logo" | "signature";
  memberId?: string;
  hasImage: boolean;
  label: string;
  hint: string;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [version, setVersion] = useState(0);
  const src = `/api/branding?kind=${kind}${memberId ? `&member=${memberId}` : ""}&v=${version}`;

  function upload(file: File) {
    const form = new FormData();
    form.set("kind", kind);
    if (memberId) form.set("member", memberId);
    form.set("file", file);
    startTransition(async () => {
      const response = await fetch("/api/branding", { method: "POST", body: form });
      const body = (await response.json().catch(() => null)) as { ok: boolean; message: string } | null;
      setResult(body ?? { ok: false, message: "Upload failed." });
      if (body?.ok) {
        setVersion((value) => value + 1);
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{label}</p>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex h-20 w-48 items-center justify-center overflow-hidden rounded-lg border bg-white">
          {hasImage || version > 0 ? (
            // eslint-disable-next-line @next/next/no-img-element -- private, auth-checked preview
            <img src={src} alt={`${label} preview`} className="max-h-full max-w-full object-contain" />
          ) : (
            <span className="text-xs text-muted-foreground">None yet</span>
          )}
        </div>
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg"
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) upload(file);
            event.target.value = "";
          }}
        />
        <Button type="button" variant="outline" disabled={pending} onClick={() => input.current?.click()}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <ImageUp aria-hidden />}
          {hasImage ? "Replace" : "Upload"}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{hint}</p>
      {result && <Feedback state={{ status: "done", ...result }} />}
    </div>
  );
}
