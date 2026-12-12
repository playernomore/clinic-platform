"use client";

import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, UserPlus, UserRound } from "lucide-react";

import { inviteStaffAction, updateStaffAction, type StaffFormState } from "@/app/app/settings/staff/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import type { MemberRole } from "@/types/database";
import Link from "next/link";

export type StaffRow = {
  id: string;
  email: string;
  role: MemberRole;
  is_active: boolean;
  invite_pending: boolean;
  isYou: boolean;
  /** 033: the name from the staff profile, when set. */
  name?: string | null;
  hasPhoto?: boolean;
  /** Profiles are off in the demo. */
  profileLink?: boolean;
};

const ROLE_OPTIONS: { value: MemberRole; label: string }[] = [
  { value: "owner", label: "Owner" },
  { value: "doctor", label: "Doctor" },
  { value: "secretary", label: "Front desk" },
];

export function StaffTable({ rows }: { rows: StaffRow[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  function change(id: string, patch: { role?: MemberRole; is_active?: boolean }) {
    setBusyId(id);
    setMessage(null);
    startTransition(async () => {
      const result = await updateStaffAction(id, patch);
      setMessage({ ok: result.ok, text: result.message });
      setBusyId(null);
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      <ul className="divide-y rounded-lg border">
        {rows.map((row) => (
          <li key={row.id} className={cn("flex flex-wrap items-center gap-3 px-4 py-3", !row.is_active && "bg-muted/40")}>
            <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full border bg-muted">
              {row.hasPhoto ? (
                // eslint-disable-next-line @next/next/no-img-element -- private, same-origin image behind sign-in
                <img src={`/api/staff-photo/${row.id}`} alt="" className="size-full object-cover" />
              ) : (
                <UserRound className="size-5 text-muted-foreground" aria-hidden />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">
                {row.name || row.email} {row.isYou && <span className="text-muted-foreground">(you)</span>}
              </p>
              {row.name && <p className="truncate text-xs text-muted-foreground">{row.email}</p>}
              <div className="mt-1 flex flex-wrap gap-1.5">
                {row.invite_pending && <Badge variant="outline">Invite pending</Badge>}
                {!row.is_active && <Badge variant="secondary">Deactivated</Badge>}
              </div>
            </div>
            <NativeSelect
              aria-label={`Role for ${row.email}`}
              className="w-36"
              value={row.role}
              disabled={pending || !row.is_active}
              onChange={(e) => change(row.id, { role: e.target.value as MemberRole })}
            >
              {ROLE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </NativeSelect>
            {row.profileLink && (
              <Button asChild variant="outline" size="sm">
                <Link href={`/app/settings/staff/${row.id}`}>Profile</Link>
              </Button>
            )}
            <Button
              variant={row.is_active ? "ghost" : "outline"}
              size="sm"
              disabled={pending}
              onClick={() => change(row.id, { is_active: !row.is_active })}
            >
              {busyId === row.id && <Loader2 className="animate-spin" aria-hidden />}
              {row.is_active ? "Deactivate" : "Reactivate"}
            </Button>
          </li>
        ))}
      </ul>
      <p aria-live="polite" className={cn("text-sm", message?.ok === false ? "text-destructive" : "text-emerald-700")}>
        {message?.text}
      </p>
    </div>
  );
}

const initial: StaffFormState = { status: "idle" };

export function InviteStaffForm({ doctorsFull, staffFull }: { doctorsFull: boolean; staffFull: boolean }) {
  const [state, action, pending] = useActionState(inviteStaffAction, initial);
  const [role, setRole] = useState<MemberRole>(doctorsFull && !staffFull ? "secretary" : "doctor");
  const full = (role === "doctor" && doctorsFull) || (role === "secretary" && staffFull);

  return (
    <form action={action} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_11rem_auto] sm:items-end">
        <div className="space-y-1.5">
          <Label htmlFor="invite-email">Email</Label>
          <Input id="invite-email" name="email" type="email" required placeholder="name@clinic.ph" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="invite-role">Role</Label>
          <NativeSelect id="invite-role" name="role" value={role} onChange={(e) => setRole(e.target.value as MemberRole)}>
            <option value="doctor">Doctor{doctorsFull ? " (full)" : ""}</option>
            <option value="secretary">Front desk{staffFull ? " (full)" : ""}</option>
            <option value="owner">Owner</option>
          </NativeSelect>
        </div>
        <Button type="submit" disabled={pending || full}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <UserPlus aria-hidden />}
          Send invite
        </Button>
      </div>
      {full && (
        <p className="text-sm text-amber-700">
          All {role === "doctor" ? "doctor" : "front desk"} seats in your plan are in use. Deactivate someone,{" "}
          <Link href="/app/settings/addons" className="font-medium underline underline-offset-4">
            add a seat
          </Link>
          , or{" "}
          <Link href="/app/subscription#plan-limits" className="font-medium underline underline-offset-4">
            upgrade your plan
          </Link>
          .
        </p>
      )}
      {state.status !== "idle" && (
        <p aria-live="polite" className={cn("text-sm", state.status === "error" ? "text-destructive" : "text-emerald-700")}>
          {state.message}
        </p>
      )}
    </form>
  );
}
