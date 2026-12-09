import { Suspense } from "react";
import type { Metadata } from "next";

import { QueueBoard } from "@/components/queue/queue-board";
import { QrCode } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatManilaDay } from "@/lib/format";
import { hasBillingAddon } from "@/lib/billing/data";
import { requireStaffContext } from "@/lib/staff/context";
import { listTodayQueue } from "@/lib/staff/data";
import { queueOptions } from "@/lib/staff/queue-props";
import type { QueueItem } from "@/lib/queue/rules";
import type { StaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";

export const metadata: Metadata = { title: "Front desk queue" };

export default function QueuePage() {
  return (
    <Suspense
      fallback={
        <p className="text-muted-foreground">Loading today&apos;s queue…</p>
      }
    >
      <Queue />
    </Suspense>
  );
}

async function Queue() {
  const ctx = await requireStaffContext();
  const now = currentTime();
  const items = await listTodayQueue(ctx, now);
  const options = queueOptions(ctx);
  const limits = onlineLimitsToday(ctx, items);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Front desk queue
          </h1>
          <p className="text-muted-foreground">
            {formatManilaDay(now)} · Check patients in, call them to the doctor
            and close the visit.
          </p>
          {limits.length > 0 && (
            <p
              className="mt-2 flex flex-wrap gap-1.5 text-xs"
              aria-label="Online bookings today against the daily limits"
            >
              {limits.map((l) => (
                <Badge
                  key={l.label}
                  variant={l.used >= l.max ? "destructive" : "outline"}
                >
                  {l.label}: {l.used} / {l.max} online
                </Badge>
              ))}
            </p>
          )}
        </div>
        <PosterLinks
          branches={ctx.theme.branches.map((branch) => branch.name)}
        />
      </div>
      <QueueBoard
        clinicId={ctx.clinic.id}
        mode={ctx.mode}
        initialItems={items}
        serverTime={now.toISOString()}
        branches={options.branches}
        doctors={options.doctors}
        hmos={options.hmos}
        billing={hasBillingAddon(ctx)}
      />
    </div>
  );
}

/** Today's active online bookings against the owner's daily limits (walk-ins don't count). */
function onlineLimitsToday(ctx: StaffContext, items: QueueItem[]) {
  const online = items.filter(
    (i) =>
      i.visitType === "online_booking" &&
      i.status !== "cancelled" &&
      i.status !== "no_show",
  );
  const rows: { label: string; used: number; max: number }[] = [];
  for (const doctor of ctx.theme.doctors) {
    const max = doctor.maxDaily ?? ctx.theme.maxDailyPerDoctor;
    if (max)
      rows.push({
        label: doctor.name,
        used: online.filter((i) => i.doctor === doctor.name).length,
        max,
      });
  }
  const branchMax = ctx.theme.maxDailyPerBranch;
  if (branchMax) {
    if (ctx.theme.branches.length > 1) {
      for (const branch of ctx.theme.branches) {
        rows.push({
          label: branch.name,
          used: online.filter(
            (i) => i.branch === null || i.branch === branch.name,
          ).length,
          max: branchMax,
        });
      }
    } else {
      rows.push({ label: "Clinic", used: online.length, max: branchMax });
    }
  }
  return rows;
}

/** Printable A4 posters with the /checkin QR code, one per branch. */
function PosterLinks({ branches }: { branches: string[] }) {
  const targets = branches.length > 1 ? branches : [null];
  return (
    <div className="flex flex-wrap items-center gap-2">
      {targets.map((branch) => (
        <Button key={branch ?? "all"} variant="outline" size="sm" asChild>
          <a
            href={`/api/checkin-poster${branch ? `?branch=${encodeURIComponent(branch)}` : ""}`}
            target="_blank"
            rel="noopener"
          >
            <QrCode aria-hidden /> Lobby QR poster{branch ? ` · ${branch}` : ""}
          </a>
        </Button>
      ))}
    </div>
  );
}
