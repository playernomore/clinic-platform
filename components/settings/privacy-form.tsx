"use client";

import { useActionState, useState } from "react";
import { Loader2, Save } from "lucide-react";

import { savePrivacyAction, type PrivacyFormState } from "@/app/app/settings/privacy/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function PrivacyContactForm(props: { dpoName: string; dpoEmail: string; dpoPhone: string }) {
  // Controlled: the form resets after a server action.
  const [name, setName] = useState(props.dpoName);
  const [email, setEmail] = useState(props.dpoEmail);
  const [phone, setPhone] = useState(props.dpoPhone);
  const [state, action, pending] = useActionState<PrivacyFormState, FormData>(savePrivacyAction, { status: "idle" });

  return (
    <form action={action} className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="dpoName">Data Protection Officer</Label>
        <Input id="dpoName" name="dpoName" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="Dr. Ana Reyes" required />
        <p className="text-xs text-muted-foreground">Often the owner doctor in a small clinic. Patients contact this person about their data.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="dpoEmail">Email</Label>
          <Input id="dpoEmail" name="dpoEmail" type="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="privacy@clinic.ph" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="dpoPhone">Phone</Label>
          <Input id="dpoPhone" name="dpoPhone" maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0917 123 4567" />
        </div>
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />}
        Save
      </Button>
      {state.status === "done" && (
        <p aria-live="polite" className={state.ok ? "text-sm text-emerald-700" : "text-sm text-destructive"}>
          {state.message}
        </p>
      )}
    </form>
  );
}
