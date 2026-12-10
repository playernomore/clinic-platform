import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { listAllTrials, type TrialRow } from "@/lib/admin/trials";
import { currentTime } from "@/lib/time";
import { formatTrialDate } from "@/lib/trial";
import { formatPeso } from "@/lib/utils";

export const metadata: Metadata = { title: "Free trials · VELTY Solutions Control Panel" };

export default function AdminTrialsPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Free trials</h1>
        <p className="mt-1 text-muted-foreground">
          Every free trial on VELTYCare and VELTYStudio: 14 days free, then 7 days of grace, then locked. Accounts in grace
          and trials about to end come first: call them before they lapse.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading trials…</p>}>
        <TrialsTable />
      </Suspense>
    </div>
  );
}

async function TrialsTable() {
  const admin = await requirePlatformAdmin();
  const now = currentTime();
  const { rows, studioError } = await listAllTrials(admin, now);
  return (
    <>
      {studioError && (
        <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          VELTYStudio trials are missing: {studioError}
        </p>
      )}
      <Card className="gap-0 py-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground uppercase">
              <tr>
                <th className="px-4 py-3 font-medium">Account</th>
                <th className="px-4 py-3 font-medium">App</th>
                <th className="px-4 py-3 font-medium">Package</th>
                <th className="px-4 py-3 font-medium">Trial ends</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-muted-foreground">
                    No free trials right now.
                  </td>
                </tr>
              )}
              {rows.map((row) => (
                <tr key={`${row.product}-${row.id}`} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="px-4 py-3">
                    <Link href={row.href} className="font-medium hover:underline">
                      {row.name}
                    </Link>
                    <p className="text-xs text-muted-foreground">{row.address}</p>
                  </td>
                  <td className="px-4 py-3">{row.product}</td>
                  <td className="px-4 py-3">
                    {row.packageName}
                    <p className="text-xs text-muted-foreground">{formatPeso(row.monthlyPhp)}/mo if converted</p>
                  </td>
                  <td className="px-4 py-3">{formatTrialDate(row.endsAt)}</td>
                  <td className="px-4 py-3">
                    <TrialStateBadge row={row} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="text-xs text-muted-foreground">Extend or convert a trial on the account&apos;s own page.</p>
    </>
  );
}

function TrialStateBadge({ row }: { row: TrialRow }) {
  const days = `${row.daysLeft} day${row.daysLeft === 1 ? "" : "s"} left`;
  if (row.state === "grace") {
    return (
      <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900">
        Grace · {days}
      </Badge>
    );
  }
  if (row.state === "ended") return <Badge variant="destructive">Locked</Badge>;
  return (
    <Badge
      variant="outline"
      className={row.daysLeft <= 3 ? "border-amber-300 bg-amber-50 text-amber-900" : "border-sky-300 bg-sky-50 text-sky-900"}
    >
      Trial · {days}
    </Badge>
  );
}
