import { Suspense } from "react";
import type { Metadata } from "next";
import { CheckCircle2, CloudUpload, FolderLock, Info, ShieldCheck, TriangleAlert } from "lucide-react";

import { BackupControls } from "@/components/staff/backup-controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { driveAvailability, getDriveStatus } from "@/lib/drive/backup";
import { formatManilaDate, formatManilaTime } from "@/lib/format";
import { PLANS } from "@/lib/plans";
import { requireStaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";

export const metadata: Metadata = { title: "Google Drive backup" };

export default function BackupPage({ searchParams }: PageProps<"/app/settings/backup">) {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Google Drive backup</h1>
        <p className="mt-1 text-muted-foreground">
          A one-way copy of your patient records in your clinic&apos;s own Google Drive. ClinicSuite stays the main
          record; nothing in Drive is ever read back.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading backup status…</p>}>
        <Backup searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const NOTICES: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "Google Drive is connected. The first backup starts on the next run, or press Back up now." },
  cancelled: { ok: false, text: "Google Drive was not connected: the consent screen was closed." },
  scope: { ok: false, text: "Google Drive was not connected: allow access to the files ClinicSuite creates, then try again." },
  error: { ok: false, text: "Google Drive could not be connected. Please try again." },
};

function when(iso: string | null): string {
  return iso ? `${formatManilaDate(iso)}, ${formatManilaTime(iso)}` : "Never";
}

async function Backup({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [query, ctx] = await Promise.all([searchParams, requireStaffContext()]);
  if (ctx.role !== "owner") {
    return (
      <Card>
        <CardContent className="pt-6 text-sm text-muted-foreground">Only the clinic owner can manage backups.</CardContent>
      </Card>
    );
  }

  const availability = driveAvailability(ctx);
  if (availability.state === "not_in_plan") {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CloudUpload className="size-5" aria-hidden /> Available on Growth Clinic and Managed Multi-Branch
          </CardTitle>
          <CardDescription>
            Package {ctx.plan.tier} ({ctx.plan.name}) keeps records in ClinicSuite with one-click patient ZIP export.
            Upgrade to Package B for a daily Google Drive backup, or Package C for real-time sync.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
          {[PLANS.B, PLANS.C].map((plan) => (
            <div key={plan.tier} className="rounded-lg border p-4">
              <p className="font-medium">
                Package {plan.tier} · {plan.name}
              </p>
              <p className="text-muted-foreground">
                {plan.driveSync === "realtime" ? "Real-time Drive sync" : "Daily Drive backup"} · from ₱
                {plan.launchPricePhp.toLocaleString("en-PH")}/mo
              </p>
            </div>
          ))}
        </CardContent>
      </Card>
    );
  }
  if (availability.state === "disabled") {
    return (
      <Card>
        <CardContent className="flex gap-3 pt-6 text-sm text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          Google Drive backup is included in your package but has not been switched on for your clinic yet. Ask
          your ClinicSuite account manager to enable it.
        </CardContent>
      </Card>
    );
  }
  if (availability.state === "not_configured") {
    return (
      <Card>
        <CardContent className="flex gap-3 pt-6 text-sm text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          Google Drive backup is not set up on this server yet (Google OAuth client, token key and service role are
          needed). See the README.
        </CardContent>
      </Card>
    );
  }

  const status = await getDriveStatus(ctx, currentTime());
  const notice = NOTICES[typeof query.drive === "string" ? query.drive : ""];
  const schedule = availability.realtime
    ? "Real-time: each new file or note is copied within seconds, with a full check every night."
    : "Daily: new files and notes are copied every night at about 3 AM.";

  return (
    <div className="space-y-6">
      {notice && (
        <p
          role="status"
          className={`rounded-lg border p-3 text-sm ${notice.ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}
        >
          {notice.text}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            Status
            {status.connected ? (
              <Badge className="gap-1 bg-emerald-600">
                <CheckCircle2 aria-hidden /> Connected
              </Badge>
            ) : (
              <Badge variant="outline">Not connected</Badge>
            )}
            {ctx.mode === "demo" && <Badge variant="secondary">Demo: no real Google account</Badge>}
          </CardTitle>
          <CardDescription>{schedule}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {status.connected ? (
            <>
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Stat label="Backed up" value={status.done.toLocaleString()} />
                <Stat label="Waiting" value={status.pending.toLocaleString()} />
                <Stat label="Failed" value={status.failed.toLocaleString()} warn={status.failed > 0} />
                <Stat label="Last run" value={when(status.lastRunAt)} small />
              </dl>
              {status.lastError && (
                <p className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {status.lastError}
                </p>
              )}
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                <dt className="text-muted-foreground">Google account</dt>
                <dd>{status.email ?? "—"}</dd>
                <dt className="text-muted-foreground">Connected</dt>
                <dd>{when(status.connectedAt)}</dd>
                <dt className="text-muted-foreground">Folder</dt>
                <dd>
                  Clinic Records Backup / <span className="text-muted-foreground">patient ID</span> / files
                </dd>
              </dl>
              <BackupControls />
            </>
          ) : (
            <form action="/api/drive/connect" method="post">
              <Button type="submit">
                <CloudUpload aria-hidden /> Connect Google Drive
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="size-5" aria-hidden /> Privacy (RA 10173)
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2 text-sm text-muted-foreground">
            <li className="flex gap-2">
              <FolderLock className="mt-0.5 size-4 shrink-0" aria-hidden />
              ClinicSuite asks only for access to the files it creates (Google&apos;s drive.file permission). It cannot
              see anything else in your Drive.
            </li>
            <li className="flex gap-2">
              <FolderLock className="mt-0.5 size-4 shrink-0" aria-hidden />
              Folders and file names use patient IDs and dates, never patient names. Notes are saved as PDFs.
            </li>
            <li className="flex gap-2">
              <FolderLock className="mt-0.5 size-4 shrink-0" aria-hidden />
              Use a clinic-owned Google Workspace account with 2-step verification, and do not share the backup
              folder. Each connection, disconnection and backup run is recorded in the audit log.
            </li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({ label, value, warn, small }: { label: string; value: string; warn?: boolean; small?: boolean }) {
  return (
    <div className="rounded-lg border p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={`${small ? "text-sm" : "text-2xl"} font-semibold tabular-nums ${warn ? "text-amber-700" : ""}`}>
        {value}
      </dd>
    </div>
  );
}
