import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Download, Stethoscope } from "lucide-react";

import { NoteTimeline } from "@/components/consult/note-timeline";
import { PortalLinkControls } from "@/components/portal/visit-portal-card";
import { RecordList } from "@/components/records/record-list";
import { RecordUploader } from "@/components/records/record-uploader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ageOn, formatManilaDate, formatManilaTime, formatMobile } from "@/lib/format";
import { STATUS_LABEL, branchPrefixes, ticketLabel } from "@/lib/queue/rules";
import { isClinician } from "@/lib/consult/notes";
import { isUuid } from "@/lib/records/rules";
import { logAudit } from "@/lib/staff/audit";
import { requireStaffContext } from "@/lib/staff/context";
import { getPatientChart, getUsage, maxUploadBytes } from "@/lib/staff/data";
import { currentTime } from "@/lib/time";

export const metadata: Metadata = { title: "Patient chart" };

export default function PatientPage({ params }: PageProps<"/app/patients/[id]">) {
  return (
    <div className="space-y-6">
      <Link href="/app/patients" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline">
        <ArrowLeft className="size-4" aria-hidden /> All patients
      </Link>
      <Suspense fallback={<p className="text-muted-foreground">Loading chart…</p>}>
        <Chart params={params} />
      </Suspense>
    </div>
  );
}

async function Chart({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, ctx] = await Promise.all([params, requireStaffContext()]);
  if (!isUuid(id)) notFound();
  const now = currentTime();
  const [chart, usage] = await Promise.all([getPatientChart(ctx, id, now), getUsage(ctx, now)]);
  if (!chart) notFound();

  const { patient, appointments, records } = chart;
  await logAudit(ctx, "patient.chart_viewed", "patients", patient.id, {}, now);
  const clinician = isClinician(ctx.role);
  const notes = records.filter((record) => record.clinical_notes);
  const files = records.filter((record) => record.storage_path);
  const visitDates = new Map(appointments.map((appt) => [appt.id, appt.scheduled_at]));
  const prefixes = branchPrefixes(ctx.theme.branches.map((branch) => branch.name));
  const age = ageOn(patient.birth_date, now);
  const details: [string, string | null][] = [
    ["Age", age != null ? `${age} years` : null],
    ["Sex", patient.sex],
    ["Birth date", patient.birth_date ? formatManilaDate(`${patient.birth_date}T00:00:00+08:00`) : null],
    ["Mobile", formatMobile(patient.mobile_number)],
    ["Senior / PWD ID", patient.senior_pwd_id],
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{patient.full_name}</h1>
        {patient.senior_pwd_id && <Badge variant="secondary">Senior/PWD · 20% discount</Badge>}
        {clinician && (
          <Button variant="outline" size="sm" className="sm:ml-auto" asChild>
            <a href={`/api/patients/${patient.id}/export`}>
              <Download aria-hidden /> Export records (ZIP)
            </a>
          </Button>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Files &amp; results</CardTitle>
              <CardDescription>
                Lab results, imaging and certificates. Stored privately; each opened link expires in 15 minutes and is
                logged.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <RecordUploader
                patientId={patient.id}
                usedBytes={usage.used}
                quotaBytes={usage.quota}
                maxBytes={maxUploadBytes(ctx)}
                demo={ctx.mode === "demo"}
              />
              <RecordList
                records={files.map((record) => ({
                  id: record.id,
                  title: record.title,
                  recordType: record.record_type,
                  createdAt: record.created_at,
                  sizeBytes: record.file_size_bytes,
                  mimeType: record.mime_type,
                  hasFile: !!record.storage_path,
                }))}
              />
            </CardContent>
          </Card>

          {clinician && (
            <Card>
              <CardHeader>
                <CardTitle>Clinical notes</CardTitle>
                <CardDescription>Consult notes, prescriptions and certificates. Write new ones from a visit&apos;s consult screen.</CardDescription>
              </CardHeader>
              <CardContent>
                <NoteTimeline
                  notes={notes}
                  canPrint
                  empty="No written notes yet."
                  visitLabel={(note) => {
                    const at = note.appointment_id ? visitDates.get(note.appointment_id) : null;
                    return at ? `Visit on ${formatManilaDate(at)}` : null;
                  }}
                />
              </CardContent>
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Details</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                {details.map(([label, value]) => (
                  <div key={label} className="contents">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd>{value ?? "—"}</dd>
                  </div>
                ))}
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Patient portal</CardTitle>
            </CardHeader>
            <CardContent>
              <PortalLinkControls patientId={patient.id} hasMobile={/\d{4}$/.test(patient.mobile_number ?? "")} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Visits</CardTitle>
            </CardHeader>
            <CardContent>
              {appointments.length === 0 ? (
                <p className="text-sm text-muted-foreground">No visits yet.</p>
              ) : (
                <ul className="space-y-3 text-sm">
                  {appointments.map((appt) => (
                    <li key={appt.id} className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-medium">
                          {formatManilaDate(appt.scheduled_at)} · {formatManilaTime(appt.scheduled_at)}
                        </p>
                        <p className="text-muted-foreground">
                          {[appt.requested_doctor, appt.branch_name, appt.visit_type === "walk_in" ? "Walk-in" : "Online"]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <Badge variant="outline">{STATUS_LABEL[appt.status]}</Badge>
                        {["waiting", "in_consult", "completed"].includes(appt.status) && (
                          <Link href={`/app/consult/${appt.id}`} className="inline-flex items-center gap-1 text-xs hover:underline">
                            <Stethoscope className="size-3" aria-hidden /> Consult
                          </Link>
                        )}
                        {appt.queue_number != null && (
                          <span className="text-xs text-muted-foreground">No. {ticketLabel(appt.queue_number, appt.branch_name ? prefixes[appt.branch_name] : null)}</span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
