import { Suspense } from "react";
import type { Metadata } from "next";

import { QueueBoard } from "@/components/queue/queue-board";
import { formatManilaDay } from "@/lib/format";
import { hasBillingAddon } from "@/lib/billing/data";
import { requireStaffContext } from "@/lib/staff/context";
import { listTodayQueue } from "@/lib/staff/data";
import { queueOptions } from "@/lib/staff/queue-props";
import { currentTime } from "@/lib/time";

export const metadata: Metadata = { title: "Front desk queue" };

export default function QueuePage() {
  return (
    <Suspense fallback={<p className="text-muted-foreground">Loading today&apos;s queue…</p>}>
      <Queue />
    </Suspense>
  );
}

async function Queue() {
  const ctx = await requireStaffContext();
  const now = currentTime();
  const items = await listTodayQueue(ctx, now);
  const options = queueOptions(ctx);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Front desk queue</h1>
        <p className="text-muted-foreground">
          {formatManilaDay(now)} · Check patients in, call them to the doctor and close the visit.
        </p>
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
