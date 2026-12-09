"use client";

import { useCallback, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { MonitorPlay, Radio, Receipt, RefreshCw, Stethoscope, WifiOff } from "lucide-react";

import { changeQueueStatus } from "@/app/app/queue/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Label } from "@/components/ui/label";
import { ageOn, formatManilaTime, formatMinutes } from "@/lib/format";
import {
  STATUS_LABEL,
  TRANSITIONS,
  actionLabel,
  columnOf,
  primaryMove,
  queueErrorMessage,
  sortQueue,
  ticketLabel,
  type QueueColumn,
  type QueueItem,
} from "@/lib/queue/rules";
import { cn } from "@/lib/utils";
import type { AppointmentStatus } from "@/types/database";
import { useLiveQueue, type LiveStatus } from "./use-live-queue";
import { WalkInForm } from "./walk-in-form";

export type QueueBoardProps = {
  clinicId: string;
  mode: "supabase" | "demo";
  initialItems: QueueItem[];
  serverTime: string;
  branches: { name: string; prefix: string | null }[];
  doctors: { name: string; branches: string[] }[];
  hmos: string[];
  /** Billing add-on on: completed visits get a "Bill" button. */
  billing?: boolean;
};

const COLUMNS: { id: QueueColumn; title: string; empty: string }[] = [
  { id: "scheduled", title: "Expected today", empty: "No more bookings expected." },
  { id: "waiting", title: "Waiting", empty: "Nobody is waiting." },
  { id: "in_consult", title: "In consult", empty: "No one is with a doctor." },
  { id: "done", title: "Done", empty: "Finished visits show here." },
];

export function QueueBoard(props: QueueBoardProps) {
  const { items, setItems, status, now, refresh } = useLiveQueue({
    clinicId: props.clinicId,
    mode: props.mode,
    initialItems: props.initialItems,
    serverTime: props.serverTime,
  });
  const [branch, setBranch] = useState<string>("");
  const [doctor, setDoctor] = useState<string>("");
  const [message, setMessage] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const prefixes = useMemo(
    () => Object.fromEntries(props.branches.map((item) => [item.name, item.prefix])),
    [props.branches],
  );

  const visible = items.filter(
    (item) =>
      (!branch || item.branch === branch) &&
      (!doctor || item.doctor === doctor || (doctor === "__none" && !item.doctor)),
  );

  const move = useCallback(
    (item: QueueItem, to: AppointmentStatus) => {
      setMessage(null);
      setPendingId(item.id);
      // Optimistic: move the card now; the server assigns the queue number.
      setItems((current) => current.map((row) => (row.id === item.id ? { ...row, status: to } : row)));
      startTransition(async () => {
        const result = await changeQueueStatus(item.id, to);
        if (!result.ok) setMessage(queueErrorMessage(result.reason));
        await refresh();
        setPendingId(null);
      });
    },
    [refresh, setItems],
  );

  const counts = {
    waiting: visible.filter((item) => item.status === "waiting").length,
    inConsult: visible.filter((item) => item.status === "in_consult").length,
    done: visible.filter((item) => item.status === "completed").length,
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap sm:gap-4">
        {props.branches.length > 1 && (
          <div className="grid gap-1.5">
            <Label htmlFor="queue-branch">Branch</Label>
            <NativeSelect
              id="queue-branch"
              value={branch}
              onChange={(event) => setBranch(event.target.value)}
              className="sm:w-44"
            >
              <option value="">All branches</option>
              {props.branches.map((item) => (
                <option key={item.name} value={item.name}>
                  {item.name}
                </option>
              ))}
            </NativeSelect>
          </div>
        )}
        {props.doctors.length > 1 && (
          <div className="grid gap-1.5">
            <Label htmlFor="queue-doctor">Doctor</Label>
            <NativeSelect
              id="queue-doctor"
              value={doctor}
              onChange={(event) => setDoctor(event.target.value)}
              className="sm:w-52"
            >
              <option value="">All doctors</option>
              {props.doctors.map((item) => (
                <option key={item.name} value={item.name}>
                  {item.name}
                </option>
              ))}
              <option value="__none">Next available</option>
            </NativeSelect>
          </div>
        )}
        <div className="col-span-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>
            <strong className="text-foreground">{counts.waiting}</strong> waiting
          </span>
          <span aria-hidden>·</span>
          <span>
            <strong className="text-foreground">{counts.inConsult}</strong> in consult
          </span>
          <span aria-hidden>·</span>
          <span>
            <strong className="text-foreground">{counts.done}</strong> seen today
          </span>
        </div>
        <div className="col-span-2 flex items-center gap-2 sm:ml-auto">
          <ConnectionBadge status={status} />
          <Button variant="outline" size="sm" asChild>
            <Link href={branch ? `/app/queue/display?branch=${encodeURIComponent(branch)}` : "/app/queue/display"} target="_blank">
              <MonitorPlay aria-hidden /> TV display
            </Link>
          </Button>
        </div>
      </div>

      <WalkInForm
        branches={props.branches}
        doctors={props.doctors}
        hmos={props.hmos}
        defaultBranch={branch || null}
        onAdded={refresh}
      />

      <p aria-live="assertive" className={cn("text-sm text-destructive", !message && "sr-only")}>
        {message}
      </p>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {COLUMNS.map((column) => {
          const columnItems = sortQueue(
            visible.filter((item) => columnOf(item.status) === column.id),
            column.id,
          );
          return (
            <section
              key={column.id}
              aria-labelledby={`col-${column.id}`}
              className={cn(
                "flex min-w-0 flex-col gap-3 rounded-xl border bg-muted/40 p-3",
                column.id === "waiting" && "bg-amber-50/60 dark:bg-amber-950/20",
                column.id === "in_consult" && "bg-emerald-50/60 dark:bg-emerald-950/20",
              )}
            >
              <h2 id={`col-${column.id}`} className="flex items-center justify-between px-1 text-sm font-semibold">
                {column.title}
                <Badge variant="secondary">{columnItems.length}</Badge>
              </h2>
              {columnItems.length === 0 ? (
                <p className="px-1 py-6 text-center text-sm text-muted-foreground">{column.empty}</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {columnItems.map((item) => (
                    <QueueCard
                      key={item.id}
                      item={item}
                      now={now}
                      prefix={item.branch ? (prefixes[item.branch] ?? null) : null}
                      showBranch={props.branches.length > 1 && !branch}
                      pending={pendingId === item.id}
                      onMove={move}
                      billing={!!props.billing}
                    />
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function ConnectionBadge({ status }: { status: LiveStatus }) {
  if (status === "live") {
    return (
      <Badge variant="outline" className="gap-1 border-emerald-300 text-emerald-700">
        <Radio aria-hidden /> Live
      </Badge>
    );
  }
  if (status === "polling") {
    return (
      <Badge variant="outline" className="gap-1" title="Demo mode refreshes every 2 seconds">
        <RefreshCw aria-hidden /> Auto-refresh
      </Badge>
    );
  }
  if (status === "offline") {
    return (
      <Badge variant="outline" className="gap-1 border-amber-300 text-amber-700" role="status">
        <WifiOff aria-hidden /> Reconnecting…
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="gap-1">
      Connecting…
    </Badge>
  );
}

function minutesSince(iso: string | null, now: number): number | null {
  if (!iso) return null;
  return (now - new Date(iso).getTime()) / 60000;
}

function QueueCard({
  item,
  now,
  prefix,
  showBranch,
  pending,
  onMove,
  billing,
}: {
  billing: boolean;
  item: QueueItem;
  now: number;
  prefix: string | null;
  showBranch: boolean;
  pending: boolean;
  onMove: (item: QueueItem, to: AppointmentStatus) => void;
}) {
  const age = ageOn(item.patient.birthDate, new Date(now));
  const primary = primaryMove(item.status);
  const moves = TRANSITIONS[item.status];

  let timing: string;
  if (item.status === "waiting") {
    const waited = minutesSince(item.checkedInAt, now);
    timing = waited != null ? `Waiting ${formatMinutes(waited)}` : "Waiting";
  } else if (item.status === "in_consult") {
    const inRoom = minutesSince(item.consultStartedAt, now);
    timing = inRoom != null ? `With doctor ${formatMinutes(inRoom)}` : "With doctor";
  } else if (item.status === "completed" && item.completedAt) {
    timing = `Done ${formatManilaTime(item.completedAt)}`;
  } else if (item.status === "scheduled") {
    timing = `${item.visitType === "walk_in" ? "Walk-in" : "Booked"} ${formatManilaTime(item.scheduledAt)}`;
  } else {
    timing = STATUS_LABEL[item.status];
  }

  return (
    <li
      className={cn(
        "rounded-lg border bg-background p-3 shadow-xs transition-opacity",
        pending && "opacity-60",
        (item.status === "cancelled" || item.status === "no_show") && "opacity-70",
      )}
      aria-busy={pending}
    >
      <div className="flex items-start gap-3">
        <div
          className={cn(
            "flex h-12 min-w-12 shrink-0 items-center justify-center rounded-md px-1 font-mono text-lg font-bold tabular-nums",
            item.queueNumber ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
          )}
          aria-label={item.queueNumber ? `Queue number ${ticketLabel(item.queueNumber, prefix)}` : "No queue number yet"}
        >
          {ticketLabel(item.queueNumber, prefix)}
        </div>
        <div className="min-w-0 flex-1">
          <Link
            href={`/app/patients/${item.patient.id}`}
            className="block truncate font-medium hover:underline"
            title="Open patient chart"
          >
            {item.patient.name}
          </Link>
          <p className="text-xs text-muted-foreground">
            {[age != null ? `${age} y` : null, item.patient.sex, item.doctor ?? "Next available"]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">{timing}</p>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap gap-1">
        {item.visitType === "walk_in" && <Badge variant="outline">Walk-in</Badge>}
        {item.selfCheckedIn && <Badge variant="secondary">QR check-in</Badge>}
        {item.visitType === "online_booking" && item.confirmation === "sent" && (
          <Badge variant="secondary" title="Booking confirmation (SMS or email) handed to the provider">
            Confirmation sent
          </Badge>
        )}
        {item.visitType === "online_booking" && item.confirmation === "failed" && (
          <Badge variant="destructive" title="Booking confirmation failed. Call the patient to confirm.">
            Confirmation failed
          </Badge>
        )}
        {item.patientChange === "rescheduled" && (
          <Badge variant="secondary" title="The patient moved this visit using their booking link">
            Rescheduled by patient
          </Badge>
        )}
        {item.hmo && <Badge variant="outline">{item.hmo}</Badge>}
        {item.patient.seniorPwd && <Badge variant="secondary">Senior/PWD</Badge>}
        {showBranch && item.branch && <Badge variant="outline">{item.branch}</Badge>}
        {item.status === "cancelled" && item.patientChange === "cancelled" ? (
          <Badge variant="destructive" title={item.patientCancelReason ? `Reason: ${item.patientCancelReason}` : "Cancelled using their booking link"}>
            Cancelled by patient
          </Badge>
        ) : (
          (item.status === "no_show" || item.status === "cancelled") && (
            <Badge variant="destructive">{STATUS_LABEL[item.status]}</Badge>
          )
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {primary && (
          <Button size="sm" disabled={pending} onClick={() => onMove(item, primary)}>
            {actionLabel(item.status, primary)}
          </Button>
        )}
        {moves
          .filter((to) => to !== primary)
          .map((to) => (
            <Button
              key={to}
              size="sm"
              variant={to === "cancelled" || to === "no_show" ? "ghost" : "outline"}
              disabled={pending}
              onClick={() => onMove(item, to)}
            >
              {actionLabel(item.status, to)}
            </Button>
          ))}
        {(item.status === "in_consult" || item.status === "waiting") && (
          <Button size="sm" variant={item.status === "in_consult" ? "secondary" : "ghost"} asChild>
            <Link href={`/app/consult/${item.id}`}>
              <Stethoscope aria-hidden /> Consult
            </Link>
          </Button>
        )}
        {billing && item.status === "completed" && (
          <Button size="sm" variant="outline" asChild>
            <Link href={`/app/billing/visit/${item.id}`}>
              <Receipt aria-hidden /> Bill
            </Link>
          </Button>
        )}
      </div>
    </li>
  );
}
