import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { formatManilaDate, formatManilaTime } from "@/lib/format";
import { RECORD_TYPE_LABEL, isRecordType } from "@/lib/records/rules";
import { listAudit, type AuditEntry } from "@/lib/staff/audit";
import { AUDIT_FILTERS, auditLabel } from "@/lib/staff/audit-labels";
import { FREE_AUDIT_DAYS, parseAuditQuery } from "@/lib/staff/audit-query";
import { searchPatients } from "@/lib/staff/data";
import { getClinicUpgradeState } from "@/lib/upgrades/clinic";
import { UpgradeModal } from "@/components/upgrades/upgrade-modal";
import { requireStaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";
import { upgradePrice } from "@/lib/prices";

export const metadata: Metadata = { title: "Audit log" };

export default function AuditPage({ searchParams }: PageProps<"/app/settings/audit">) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Audit log</h1>
        <p className="mt-1 text-muted-foreground">
          Who opened, wrote, uploaded, exported or backed up patient information, as the Data Privacy Act (RA 10173)
          expects you to be able to show. Entries cannot be edited or deleted.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading audit log…</p>}>
        <Audit searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function detailText(entry: AuditEntry): string | null {
  const d = entry.details;
  if (entry.action === "patient.exported") {
    return `${d.files ?? 0} files, ${d.notes ?? 0} notes${d.missing ? `, ${d.missing} missing` : ""}`;
  }
  if (entry.action === "drive.backup.run") {
    return d.error ? String(d.error) : `${d.uploaded ?? 0} copied${d.failed ? `, ${d.failed} failed` : ""}`;
  }
  if (
    (entry.action === "medical_record.written" || entry.action === "medical_record.printed") &&
    isRecordType(d.record_type)
  ) {
    return RECORD_TYPE_LABEL[d.record_type];
  }
  if (entry.action === "patient.chart_viewed" && d.via === "consult") return "from consult screen";
  if (entry.action === "drive.connected" && typeof d.google_email === "string") return d.google_email;
  if (entry.action === "audit.exported") return `${d.from} to ${d.to}`;
  return null;
}

async function Audit({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [params, ctx] = await Promise.all([searchParams, requireStaffContext()]);
  if (ctx.role !== "owner") {
    return (
      <Card>
        <CardContent className="pt-6 text-sm text-muted-foreground">
          Only the clinic owner can view the audit log.
        </CardContent>
      </Card>
    );
  }
  const now = currentTime();
  const full = ctx.clinic.has_audit_logs;
  const query = parseAuditQuery(params, now, 50, full);
  const patientIds = query.patient
    ? (await searchPatients(ctx, query.patient, now)).slice(0, 20).map((patient) => patient.id)
    : null;
  const { entries, hasMore } = await listAudit(ctx, { ...query, patientIds }, now);
  const requested = full
    ? false
    : (await getClinicUpgradeState(ctx)).openRequests.some((row) => row.code === "addon_audit_logs");

  const link = (overrides: Record<string, string | number>) => {
    const search = new URLSearchParams({
      from: query.from,
      to: query.to,
      group: query.group,
      page: String(query.page),
      patient: query.patient,
    });
    for (const [key, value] of Object.entries(overrides)) search.set(key, String(value));
    if (!search.get("group")) search.delete("group");
    if (!search.get("patient")) search.delete("patient");
    return `?${search}`;
  };
  const csv = `/api/audit/export${link({}).replace(/&?page=\d+/, "")}`;

  return (
    <>
      {!full && (
        <Card className="border-amber-200 bg-amber-50/40">
          <CardContent className="flex flex-wrap items-center gap-3 pt-6 text-sm">
            <p className="min-w-0 flex-1">
              You&apos;re seeing the last {FREE_AUDIT_DAYS} days. The <strong>RA 10173 Privacy &amp; Audit Log</strong>{" "}
              add-on unlocks a full year, search by patient, and CSV downloads for a Data Privacy request or NPC
              inquiry.
            </p>
            <UpgradeModal
              code="addon_audit_logs"
              price={await upgradePrice("addon_audit_logs")}
              canRequest
              requested={requested}
              label={requested ? "Requested" : "Unlock full audit log"}
            />
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader className="gap-4">
          <form className="flex flex-wrap items-end gap-3" method="get">
            <div className="grid gap-1.5">
              <Label htmlFor="audit-from">From</Label>
              <Input
                id="audit-from"
                type="date"
                name="from"
                defaultValue={query.from}
                max={query.to}
                className="w-40"
                disabled={!full}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="audit-to">To</Label>
              <Input id="audit-to" type="date" name="to" defaultValue={query.to} className="w-40" disabled={!full} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="audit-group">Activity</Label>
              <NativeSelect id="audit-group" name="group" defaultValue={query.group} className="w-48">
                <option value="">Everything</option>
                {AUDIT_FILTERS.map((filter) => (
                  <option key={filter.value} value={filter.value}>
                    {filter.label}
                  </option>
                ))}
              </NativeSelect>
            </div>
            {full && (
              <div className="grid gap-1.5">
                <Label htmlFor="audit-patient">Patient</Label>
                <Input
                  id="audit-patient"
                  name="patient"
                  defaultValue={query.patient}
                  placeholder="Name or mobile"
                  className="w-48"
                  maxLength={80}
                />
              </div>
            )}
            <Button type="submit" variant="secondary">
              Show
            </Button>
            {full && (
              <Button variant="outline" className="sm:ml-auto" asChild>
                <a href={csv}>
                  <Download aria-hidden /> Download CSV
                </a>
              </Button>
            )}
          </form>
          <div>
            <CardTitle className="text-base">
              {formatManilaDate(`${query.from}T00:00:00+08:00`)} to {formatManilaDate(`${query.to}T00:00:00+08:00`)}
            </CardTitle>
            <CardDescription>Philippine time. Newest first, 50 per page.</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          {entries.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No activity in this period.</p>
          ) : (
            <div className="-mx-6 overflow-x-auto px-6">
              <table className="w-full min-w-[40rem] text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th scope="col" className="py-2 pr-4 font-medium">
                      When
                    </th>
                    <th scope="col" className="py-2 pr-4 font-medium">
                      Who
                    </th>
                    <th scope="col" className="py-2 pr-4 font-medium">
                      What
                    </th>
                    <th scope="col" className="py-2 font-medium">
                      Record
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {entries.map((entry) => {
                    const detail = detailText(entry);
                    return (
                      <tr key={entry.id} className="align-top">
                        <td className="py-2 pr-4 whitespace-nowrap tabular-nums">
                          {formatManilaDate(entry.at)}
                          <span className="block text-xs text-muted-foreground">{formatManilaTime(entry.at)}</span>
                        </td>
                        <td className="py-2 pr-4">{entry.actor}</td>
                        <td className="py-2 pr-4">
                          {auditLabel(entry.action)}
                          {detail && <span className="block text-xs text-muted-foreground">{detail}</span>}
                        </td>
                        <td className="py-2">
                          {entry.table === "patients" && entry.targetId ? (
                            <Link
                              href={`/app/patients/${entry.targetId}`}
                              className="font-mono text-xs hover:underline"
                            >
                              patient {entry.targetId.slice(0, 8)}
                            </Link>
                          ) : (
                            <span className="font-mono text-xs text-muted-foreground">
                              {entry.targetId ? `${entry.table.replace(/_/g, " ")} ${entry.targetId.slice(0, 8)}` : "—"}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="mt-4 flex items-center justify-between">
            {query.page > 1 ? (
              <Button variant="outline" size="sm" asChild>
                <Link href={link({ page: query.page - 1 })}>
                  <ChevronLeft aria-hidden /> Newer
                </Link>
              </Button>
            ) : (
              <span />
            )}
            <Badge variant="outline">Page {query.page}</Badge>
            {hasMore ? (
              <Button variant="outline" size="sm" asChild>
                <Link href={link({ page: query.page + 1 })}>
                  Older <ChevronRight aria-hidden />
                </Link>
              </Button>
            ) : (
              <span />
            )}
          </div>
        </CardContent>
      </Card>
    </>
  );
}
