import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { UserCheck } from "lucide-react";

import { NewClinicForm, type ClinicPrefill } from "@/components/admin/new-clinic-form";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { getLead } from "@/lib/admin/leads";
import { getRootDomain } from "@/lib/tenant";

export const metadata: Metadata = { title: "New clinic · VELTY Solutions Control Panel" };

export default function NewClinicPage({ searchParams }: PageProps<"/admin/clinics/new">) {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">New clinic</h1>
        <p className="mt-1 text-muted-foreground">
          Sets up the clinic, its package limits and a starter website, and invites the owner.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <PrefilledForm searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

/** ?lead=<id> (from "Convert to clinic") fills the form from that sales lead. */
async function PrefilledForm({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [query, admin] = await Promise.all([searchParams, requirePlatformAdmin()]);
  const leadId = typeof query.lead === "string" ? query.lead : null;
  const data = leadId ? await getLead(admin, leadId) : null;
  const lead = data && !data.lead.converted_clinic_id ? data.lead : null;
  const prefill: ClinicPrefill | null = lead
    ? {
        leadId: lead.id,
        name: lead.clinic_name,
        specialty: lead.specialty,
        city: lead.city,
        email: lead.email,
        tier: lead.interested_tier,
      }
    : null;

  return (
    <>
      {lead && (
        <p className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <UserCheck className="size-4 shrink-0" aria-hidden />
          <span>
            Filled in from the lead{" "}
            <Link href={`/admin/leads/${lead.id}`} className="font-medium underline">
              {lead.clinic_name}
            </Link>
            . Creating the clinic marks the lead Won.
          </span>
        </p>
      )}
      <NewClinicForm rootDomain={getRootDomain()} prefill={prefill} />
    </>
  );
}
