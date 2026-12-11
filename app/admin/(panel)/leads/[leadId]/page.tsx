import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Building2, Mail, MessageCircle, Phone } from "lucide-react";

import { LeadNoteForm, LeadUpdateForm } from "@/components/admin/lead-forms";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { STATUS_TONE, getLead, leadStatusLabel } from "@/lib/admin/leads";
import { formatManilaDate, formatManilaTime, formatMobile } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Lead · VELTY Solutions Control Panel" };

export default function LeadPage({ params }: PageProps<"/admin/leads/[leadId]">) {
  return (
    <div className="space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href="/admin/leads">
          <ArrowLeft aria-hidden /> All leads
        </Link>
      </Button>
      <Suspense fallback={<p className="text-muted-foreground">Loading lead…</p>}>
        <LeadDetail params={params} />
      </Suspense>
    </div>
  );
}

async function LeadDetail({ params }: { params: Promise<{ leadId: string }> }) {
  const [{ leadId }, admin] = await Promise.all([params, requirePlatformAdmin()]);
  const data = await getLead(admin, leadId);
  if (!data) notFound();
  const { lead, notes } = data;

  const facts: [string, string | null][] = [
    ["Specialty", lead.specialty],
    ["City", lead.city],
    ["Doctors", lead.doctors != null ? String(lead.doctors) : null],
    ["Branches", lead.branches != null ? String(lead.branches) : null],
    ["Source", lead.source === "website" ? "Book a demo form" : lead.source === "trial" ? "Free trial sign-up" : "Added by hand"],
    ["Received", `${formatManilaDate(lead.created_at)}, ${formatManilaTime(lead.created_at)}`],
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <div className="space-y-6">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{lead.clinic_name}</h1>
            <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", STATUS_TONE[lead.status])}>
              {leadStatusLabel(lead.status)}
            </span>
          </div>
          <p className="mt-1 text-muted-foreground">{lead.name}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {lead.mobile && (
              <>
                <Button asChild size="sm" variant="outline">
                  <a href={`tel:${lead.mobile}`}>
                    <Phone aria-hidden /> {formatMobile(lead.mobile)}
                  </a>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <a href={`viber://chat?number=%2B63${lead.mobile.slice(1)}`}>
                    <MessageCircle aria-hidden /> Viber
                  </a>
                </Button>
              </>
            )}
            {lead.email && (
              <Button asChild size="sm" variant="outline">
                <a href={`mailto:${lead.email}`}>
                  <Mail aria-hidden /> {lead.email}
                </a>
              </Button>
            )}
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Pipeline</CardTitle>
            <CardDescription>Status changes are added to the timeline automatically.</CardDescription>
          </CardHeader>
          <CardContent>
            <LeadUpdateForm
              key={lead.id}
              leadId={lead.id}
              status={lead.status}
              tier={lead.interested_tier}
              followUp={lead.next_follow_up_on}
              lostReason={lead.lost_reason}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Notes &amp; timeline</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <LeadNoteForm leadId={lead.id} />
            {notes.length === 0 ? (
              <p className="text-sm text-muted-foreground">No notes yet.</p>
            ) : (
              <ol className="space-y-3 border-l pl-4">
                {notes.map((note) => (
                  <li key={note.id} className="relative">
                    <span
                      className={cn(
                        "absolute top-1.5 -left-[21px] size-2.5 rounded-full",
                        note.kind === "note" ? "bg-primary" : note.kind === "converted" ? "bg-emerald-500" : "bg-muted-foreground",
                      )}
                    />
                    <p className={cn("text-sm whitespace-pre-line", note.kind !== "note" && "text-muted-foreground")}>
                      {note.body}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatManilaDate(note.created_at)}, {formatManilaTime(note.created_at)}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Convert to clinic</CardTitle>
            <CardDescription>
              {lead.converted_clinic_id
                ? "This lead is already a VELTY Care clinic."
                : "Signed up? Create their clinic with these details filled in. The lead is marked Won."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {lead.converted_clinic_id ? (
              <Button asChild variant="outline" className="w-full">
                <Link href={`/admin/clinics/${lead.converted_clinic_id}`}>
                  <Building2 aria-hidden /> Open the clinic
                </Link>
              </Button>
            ) : (
              <Button asChild className="w-full">
                <Link href={`/admin/clinics/new?lead=${lead.id}`}>
                  <Building2 aria-hidden /> Convert to clinic
                </Link>
              </Button>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Details</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[110px_1fr] gap-y-2 text-sm">
              {facts.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd>{value ?? "—"}</dd>
                </div>
              ))}
            </dl>
            {lead.message && (
              <blockquote className="mt-4 rounded-lg bg-muted/50 p-3 text-sm whitespace-pre-line">{lead.message}</blockquote>
            )}
            {lead.status === "lost" && lead.lost_reason && (
              <p className="mt-4 text-sm text-rose-700">Lost: {lead.lost_reason}</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
