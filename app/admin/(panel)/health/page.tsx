import { Suspense } from "react";
import type { Metadata } from "next";
import { CheckCircle2, CircleSlash, TriangleAlert, XCircle } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { STATUS_PAGE_URL, runHealthChecks, type HealthCheck, type HealthState } from "@/lib/admin/health";
import { BackupNowButton } from "@/components/admin/backup-now-button";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Health · VELTY Solutions Control Panel" };

export default function AdminHealthPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Health</h1>
        <p className="mt-1 text-muted-foreground">
          Live checks of every VELTY app, demo, connection and backup, run each time this page loads. Reload to check
          again. The public{" "}
          <a href={STATUS_PAGE_URL} target="_blank" rel="noreferrer" className="underline underline-offset-4">
            status page
          </a>{" "}
          checks the apps every 5 minutes and keeps 90 days of history.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Checking… (up to 8 seconds)</p>}>
        <HealthBoard />
      </Suspense>
    </div>
  );
}

const STATE_ICON: Record<HealthState, React.ReactNode> = {
  ok: <CheckCircle2 className="size-4 text-emerald-600" aria-label="OK" />,
  warn: <TriangleAlert className="size-4 text-amber-600" aria-label="Warning" />,
  down: <XCircle className="size-4 text-destructive" aria-label="Down" />,
  off: <CircleSlash className="size-4 text-muted-foreground" aria-label="Not set up" />,
};

async function HealthBoard() {
  const admin = await requirePlatformAdmin();
  const checks = await runHealthChecks(admin);
  const down = checks.filter((check) => check.state === "down").length;
  const warn = checks.filter((check) => check.state === "warn").length;
  const groups = ["Sites", "Connections", "Backups", "Settings"] as const;
  return (
    <>
      <p
        role="status"
        className={cn(
          "rounded-md border px-3 py-2 text-sm",
          down
            ? "border-destructive/40 bg-destructive/5 text-destructive"
            : warn
              ? "border-amber-300 bg-amber-50 text-amber-900"
              : "border-emerald-200 bg-emerald-50 text-emerald-900",
        )}
      >
        {down
          ? `${down} check${down === 1 ? " is" : "s are"} down.`
          : warn
            ? `Everything answers; ${warn} warning${warn === 1 ? "" : "s"}.`
            : "Everything is up."}
      </p>
      <div className="grid gap-6 lg:grid-cols-2">
        {groups.map((group) => {
          const rows = checks.filter((check) => check.group === group);
          if (!rows.length) return null;
          return (
            <Card key={group}>
              <CardHeader className="flex flex-row items-center justify-between gap-2">
                <CardTitle className="text-base">{group}</CardTitle>
                {group === "Backups" && admin.mode === "supabase" && <BackupNowButton />}
              </CardHeader>
              <CardContent>
                <ul className="divide-y text-sm">
                  {rows.map((check) => (
                    <HealthRow key={check.name} check={check} />
                  ))}
                </ul>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </>
  );
}

function HealthRow({ check }: { check: HealthCheck }) {
  return (
    <li className="flex items-start gap-2 py-2">
      <span className="mt-0.5 shrink-0">{STATE_ICON[check.state]}</span>
      <span className="min-w-0 flex-1">
        {check.href ? (
          <a href={check.href} target="_blank" rel="noreferrer" className="font-medium hover:underline">
            {check.name}
          </a>
        ) : (
          <span className="font-medium">{check.name}</span>
        )}
        <span className="block text-xs text-muted-foreground">
          {check.detail}
          {check.ms !== undefined && ` · ${check.ms} ms`}
        </span>
      </span>
    </li>
  );
}
