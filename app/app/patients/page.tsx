import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Search } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ageOn, formatMobile } from "@/lib/format";
import { requireStaffContext } from "@/lib/staff/context";
import { searchPatients } from "@/lib/staff/data";
import { currentTime } from "@/lib/time";

export const metadata: Metadata = { title: "Patients" };

export default function PatientsPage({ searchParams }: PageProps<"/app/patients">) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Patients</h1>
        <p className="text-muted-foreground">Search by name or mobile number to open a chart and upload files.</p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading patients…</p>}>
        <PatientList searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function PatientList({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [ctx, query] = await Promise.all([requireStaffContext(), searchParams]);
  const q = typeof query.q === "string" ? query.q : "";
  const now = currentTime();
  const patients = await searchPatients(ctx, q, now);

  return (
    <div className="space-y-4">
      <form role="search" className="flex max-w-md gap-2">
        <label htmlFor="patient-search" className="sr-only">
          Search patients
        </label>
        <Input id="patient-search" name="q" defaultValue={q} placeholder="Name or mobile" autoComplete="off" />
        <Button type="submit" variant="outline">
          <Search aria-hidden /> Search
        </Button>
      </form>

      {patients.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {q ? "No patients match that search." : "No patients yet. Walk-ins and online bookings appear here."}
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {patients.map((patient) => {
            const age = ageOn(patient.birth_date, now);
            return (
              <li key={patient.id}>
                <Link
                  href={`/app/patients/${patient.id}`}
                  className="flex flex-wrap items-center gap-x-4 gap-y-1 p-3 hover:bg-accent"
                >
                  <span className="min-w-48 flex-1 font-medium">{patient.full_name}</span>
                  <span className="text-sm text-muted-foreground">
                    {[age != null ? `${age} y` : null, patient.sex].filter(Boolean).join(" · ") || "—"}
                  </span>
                  <span className="w-32 text-sm text-muted-foreground tabular-nums">
                    {formatMobile(patient.mobile_number) ?? "No mobile"}
                  </span>
                  {patient.senior_pwd_id && <Badge variant="secondary">Senior/PWD</Badge>}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {patients.length === 50 && (
        <p className="text-xs text-muted-foreground">Showing the first 50. Search to narrow it down.</p>
      )}
    </div>
  );
}
