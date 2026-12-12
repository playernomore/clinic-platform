import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Download, FileText, Lock, Receipt } from "lucide-react";

import { ConsultStatusButtons } from "@/components/consult/consult-status";
import { NoteComposer } from "@/components/consult/note-composer";
import { NoteTimeline } from "@/components/consult/note-timeline";
import { PortalLinkControls, VisitPortalCard } from "@/components/portal/visit-portal-card";
import { RecordList } from "@/components/records/record-list";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isClinician } from "@/lib/consult/notes";
import { hasDispensary } from "@/lib/dispensary/data";
import { ageOn, formatManilaDate, formatManilaTime } from "@/lib/format";
import { STATUS_LABEL, branchPrefixes, ticketLabel } from "@/lib/queue/rules";
import { isUuid } from "@/lib/records/rules";
import { logAudit } from "@/lib/staff/audit";
import { hasBillingAddon } from "@/lib/billing/data";
import { requireStaffContext } from "@/lib/staff/context";
import { getConsult } from "@/lib/staff/data";
import { currentTime } from "@/lib/time";
import { hasTemplates } from "@/lib/plans";
import { getClinicUpgradeState } from "@/lib/upgrades/clinic";
import { ConsultVideoPanel } from "@/components/video/consult-video-panel";
import { getConsultForAppointment, videoEnabled } from "@/lib/video/data";

export const metadata: Metadata = { title: "Consult" };

export default function ConsultPage({ params, searchParams }: PageProps<"/app/consult/[appointmentId]">) {
  return (
    <div className="space-y-6">
      <Link href="/app/queue" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline">
        <ArrowLeft className="size-4" aria-hidden /> Queue
      </Link>
      <Suspense fallback={<p className="text-muted-foreground">Loading consult…</p>}>
        <Consult params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function certificateTemplate(name: string, age: number | null, sex: string | null, date: string): string {
  const who = [age != null ? `${age} years old` : null, sex === "F" ? "female" : sex === "M" ? "male" : null]
    .filter(Boolean)
    .join(", ");
  return [
    `This is to certify that ${name}${who ? `, ${who},` : ""} was seen and examined in this clinic on ${date}.`,
    "",
    "Diagnosis:",
    "",
    "",
    "Recommendation:",
    "",
    "",
    "This certificate is issued upon the request of the patient for whatever purpose it may serve, except for medico-legal purposes.",
  ].join("\n");
}

async function Consult({
  params,
  searchParams,
}: {
  params: Promise<{ appointmentId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ appointmentId }, ctx, query] = await Promise.all([params, requireStaffContext(), searchParams]);
  if (!isUuid(appointmentId)) notFound();
  const now = currentTime();
  const data = await getConsult(ctx, appointmentId, now);
  if (!data) notFound();

  const { appointment, patient, records } = data;
  const clinician = isClinician(ctx.role);
  await logAudit(ctx, "patient.chart_viewed", "patients", patient.id, { via: "consult" }, now);

  const age = ageOn(patient.birth_date, now);
  const prefixes = branchPrefixes(ctx.theme.branches.map((branch) => branch.name));
  const ticket = appointment.queue_number
    ? ticketLabel(appointment.queue_number, appointment.branch_name ? prefixes[appointment.branch_name] : null)
    : null;

  const notes = records.filter((record) => record.clinical_notes);
  const thisVisit = notes.filter((note) => note.appointment_id === appointment.id);
  const earlier = notes.filter((note) => note.appointment_id !== appointment.id);
  const files = records.filter((record) => record.storage_path);
  const visitDates = new Map(data.appointments.map((appt) => [appt.id, appt.scheduled_at]));
  const writable = ["waiting", "in_consult", "completed"].includes(appointment.status);
  const templatesUnlocked = hasTemplates(ctx.clinic);
  // 035: video inside the consult screen (doctors and the owner, once video consults are on).
  const video = clinician && (await videoEnabled(ctx)) ? await getConsultForAppointment(ctx, appointment.id) : undefined;
  const templatesRequested =
    !templatesUnlocked && ctx.role === "owner"
      ? (await getClinicUpgradeState(ctx)).openRequests.some((row) => row.code === "addon_custom_templates")
      : false;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start gap-4">
        {ticket && (
          <div
            className="flex h-14 min-w-14 items-center justify-center rounded-lg bg-primary px-2 font-mono text-2xl font-bold text-primary-foreground tabular-nums"
            aria-label={`Queue number ${ticket}`}
          >
            {ticket}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{patient.full_name}</h1>
            <Badge variant={appointment.status === "in_consult" ? "default" : "outline"}>
              {STATUS_LABEL[appointment.status]}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {[
              age != null ? `${age} years` : null,
              patient.sex,
              `${formatManilaDate(appointment.scheduled_at)} · ${formatManilaTime(appointment.scheduled_at)}`,
              appointment.requested_doctor ?? "Next available doctor",
              appointment.branch_name,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <div className="mt-2 flex flex-wrap gap-1">
            {appointment.visit_type === "walk_in" && <Badge variant="outline">Walk-in</Badge>}
            {appointment.hmo_provider && <Badge variant="outline">HMO: {appointment.hmo_provider}</Badge>}
            {patient.senior_pwd_id && <Badge variant="secondary">Senior/PWD · 20% discount</Badge>}
            {appointment.consult_type === "teleconsult" && <Badge variant="outline">Teleconsult</Badge>}
            {appointment.release_docs_on_payment && !appointment.is_paid && (
              <Badge variant="outline">Documents held until paid</Badge>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href={`/app/patients/${patient.id}`}>
              <FileText aria-hidden /> Full chart
            </Link>
          </Button>
          {hasBillingAddon(ctx) && (
            <Button variant="outline" size="sm" asChild>
              <Link href={`/app/billing/visit/${appointment.id}`}>
                <Receipt aria-hidden /> Bill visit
              </Link>
            </Button>
          )}
          {clinician && (
            <Button variant="outline" size="sm" asChild>
              <a href={`/api/patients/${patient.id}/export`}>
                <Download aria-hidden /> Export records
              </a>
            </Button>
          )}
        </div>
      </div>

      <ConsultStatusButtons appointmentId={appointment.id} status={appointment.status} />

      <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
        <div className="min-w-0 space-y-6">
          {clinician ? (
            <Card>
              <CardHeader>
                <CardTitle>Write</CardTitle>
                <CardDescription>
                  Saved notes cannot be edited. To correct one, save a new note; both stay in the chart and the audit
                  log.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {writable ? (
                  <NoteComposer
                    appointmentId={appointment.id}
                    canComplete={appointment.status === "in_consult"}
                    certTemplate={certificateTemplate(
                      patient.full_name,
                      age,
                      patient.sex,
                      formatManilaDate(appointment.scheduled_at),
                    )}
                    templates={{ unlocked: templatesUnlocked, canRequest: ctx.role === "owner", requested: templatesRequested }}
                  />
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Notes can be written once the patient has checked in.
                  </p>
                )}
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardContent className="flex items-start gap-3 pt-6 text-sm text-muted-foreground">
                <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
                Clinical notes are visible to doctors and the clinic owner only (RA 10173). You can still upload
                files from the patient chart.
              </CardContent>
            </Card>
          )}

          {clinician && (
            <Card>
              <CardHeader>
                <CardTitle>This visit</CardTitle>
              </CardHeader>
              <CardContent>
                <NoteTimeline
                  notes={thisVisit}
                  canPrint
                  dispensary={hasDispensary(ctx)}
                  empty="Nothing written for this visit yet."
                />
              </CardContent>
            </Card>
          )}
        </div>

        <div className="min-w-0 space-y-6">
          {video !== undefined && (video || appointment.consult_type === "teleconsult") && (
            <Card>
              <CardHeader>
                <CardTitle>Video call</CardTitle>
                <CardDescription>Private, not recorded. Your notes and e-Rx stay on this page.</CardDescription>
              </CardHeader>
              <CardContent>
                <ConsultVideoPanel
                  appointmentId={appointment.id}
                  autoStart={query.video === "1"}
                  consult={
                    video
                      ? { id: video.id, status: video.status, source: video.source, paid: !!video.paid_at }
                      : null
                  }
                />
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle>Teleconsult &amp; payment</CardTitle>
              <CardDescription>What the patient sees in their portal for this visit.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <VisitPortalCard
                appointmentId={appointment.id}
                consultType={appointment.consult_type === "teleconsult" ? "teleconsult" : "in_person"}
                meetingUrl={appointment.meeting_url ?? null}
                holdDocuments={!!appointment.release_docs_on_payment}
                isPaid={!!appointment.is_paid}
                hasProof={!!appointment.payment_proof_path}
              />
              <div className="border-t pt-4">
                <h3 className="mb-2 text-sm font-semibold">Patient portal link</h3>
                <PortalLinkControls patientId={patient.id} hasMobile={/\d{4}$/.test(patient.mobile_number ?? "")} />
              </div>
            </CardContent>
          </Card>
          {clinician && (
            <Card>
              <CardHeader>
                <CardTitle>Earlier notes</CardTitle>
                <CardDescription>{earlier.length ? `${earlier.length} from past visits` : "First visit on record"}</CardDescription>
              </CardHeader>
              <CardContent className="max-h-[36rem] overflow-y-auto">
                <NoteTimeline
                  notes={earlier}
                  canPrint
                  empty="No earlier notes."
                  visitLabel={(note) => {
                    const at = note.appointment_id ? visitDates.get(note.appointment_id) : null;
                    return at ? `Visit on ${formatManilaDate(at)}` : null;
                  }}
                />
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle>Files &amp; results</CardTitle>
              <CardDescription>Each opened file is logged. Upload new files from the full chart.</CardDescription>
            </CardHeader>
            <CardContent>
              <RecordList
                emptyText="No files yet."
                records={files.map((record) => ({
                  id: record.id,
                  title: record.title,
                  recordType: record.record_type,
                  createdAt: record.created_at,
                  sizeBytes: record.file_size_bytes,
                  mimeType: record.mime_type,
                  hasFile: true,
                }))}
              />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
