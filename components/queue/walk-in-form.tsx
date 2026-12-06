"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { UserPlus, X } from "lucide-react";

import { addWalkInAction, type WalkInState } from "@/app/app/queue/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { queueErrorMessage, ticketLabel } from "@/lib/queue/rules";

type Props = {
  branches: { name: string; prefix: string | null }[];
  doctors: { name: string; branches: string[] }[];
  hmos: string[];
  defaultBranch: string | null;
  onAdded: () => void;
};

const initialState: WalkInState = { status: "idle" };

export function WalkInForm({ branches, doctors, hmos, defaultBranch, onAdded }: Props) {
  const [open, setOpen] = useState(false);
  const [branch, setBranch] = useState(defaultBranch ?? branches[0]?.name ?? "");
  const [state, formAction, pending] = useActionState(addWalkInAction, initialState);
  const formRef = useRef<HTMLFormElement>(null);
  const lastAdded = useRef<number | null>(null);

  useEffect(() => {
    if (state.status === "added" && state.at !== lastAdded.current) {
      lastAdded.current = state.at;
      formRef.current?.reset();
      onAdded();
    }
  }, [state, onAdded]);

  const doctorsHere = doctors.filter(
    (doctor) => !branch || doctor.branches.length === 0 || doctor.branches.includes(branch),
  );
  const prefix = branches.find((item) => item.name === branch)?.prefix ?? null;

  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => setOpen(true)}>
          <UserPlus aria-hidden /> Add walk-in
        </Button>
        {state.status === "added" && (
          <p role="status" className="text-sm text-muted-foreground">
            {state.name} is now number <strong>{ticketLabel(state.queueNumber, prefix)}</strong>.
          </p>
        )}
      </div>
    );
  }

  return (
    <Card className="gap-4 py-4">
      <CardHeader className="flex flex-row items-center justify-between px-4">
        <CardTitle className="text-base">Add a walk-in patient</CardTitle>
        <Button variant="ghost" size="icon" aria-label="Close walk-in form" onClick={() => setOpen(false)}>
          <X />
        </Button>
      </CardHeader>
      <CardContent className="px-4">
        <form ref={formRef} action={formAction} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="grid gap-2">
            <Label htmlFor="walkin-name">Full name</Label>
            <Input id="walkin-name" name="fullName" required minLength={2} maxLength={120} autoComplete="off" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="walkin-mobile">Mobile (optional)</Label>
            <Input id="walkin-mobile" name="mobile" inputMode="tel" placeholder="0917 123 4567" autoComplete="off" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="walkin-birth">Birth date (optional)</Label>
            <Input id="walkin-birth" name="birthDate" type="date" />
          </div>
          {branches.length > 0 && (
            <div className="grid gap-2">
              <Label htmlFor="walkin-branch">Branch</Label>
              <NativeSelect
                id="walkin-branch"
                name="branch"
                value={branch}
                onChange={(event) => setBranch(event.target.value)}
              >
                {branches.map((item) => (
                  <option key={item.name} value={item.name}>
                    {item.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
          {doctorsHere.length > 0 && (
            <div className="grid gap-2">
              <Label htmlFor="walkin-doctor">Doctor</Label>
              <NativeSelect id="walkin-doctor" name="doctor" defaultValue="">
                <option value="">Next available</option>
                {doctorsHere.map((doctor) => (
                  <option key={doctor.name} value={doctor.name}>
                    {doctor.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
          {hmos.length > 0 && (
            <div className="grid gap-2">
              <Label htmlFor="walkin-hmo">HMO</Label>
              <NativeSelect id="walkin-hmo" name="hmo" defaultValue="">
                <option value="">None / cash</option>
                {hmos.map((hmo) => (
                  <option key={hmo} value={hmo}>
                    {hmo}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-3">
            <Button type="submit" disabled={pending}>
              {pending ? "Adding…" : "Add to queue"}
            </Button>
            <p aria-live="polite" className="text-sm">
              {state.status === "error" && <span className="text-destructive">{queueErrorMessage(state.reason)}</span>}
              {state.status === "added" && (
                <span className="text-muted-foreground">
                  {state.name} is now number <strong>{ticketLabel(state.queueNumber, prefix)}</strong>.
                </span>
              )}
            </p>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
