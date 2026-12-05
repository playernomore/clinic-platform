import { Suspense } from "react";
import type { Metadata } from "next";

import { QueueDisplay } from "@/components/queue/queue-display";
import { requireStaffContext } from "@/lib/staff/context";
import { listTodayQueue } from "@/lib/staff/data";
import { queueOptions } from "@/lib/staff/queue-props";
import { currentTime } from "@/lib/time";

export const metadata: Metadata = { title: "Waiting room display" };

/** Full-screen TV view for the waiting area: numbers only, no names. */
export default function QueueDisplayPage({ searchParams }: PageProps<"/app/queue/display">) {
  return (
    <Suspense fallback={<div className="fixed inset-0 z-[60] bg-slate-950" />}>
      <Display searchParams={searchParams} />
    </Suspense>
  );
}

async function Display({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [ctx, query] = await Promise.all([requireStaffContext(), searchParams]);
  const now = currentTime();
  const items = await listTodayQueue(ctx, now);
  const options = queueOptions(ctx);
  const requested = typeof query.branch === "string" ? query.branch : null;
  const branch = options.branches.some((item) => item.name === requested) ? requested : null;

  return (
    <QueueDisplay
      clinicId={ctx.clinic.id}
      clinicName={ctx.clinic.name}
      mode={ctx.mode}
      initialItems={items}
      serverTime={now.toISOString()}
      branch={branch}
      prefixes={options.prefixes}
      primaryColor={ctx.theme.primaryColor}
    />
  );
}
