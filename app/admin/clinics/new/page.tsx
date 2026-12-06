import type { Metadata } from "next";

import { NewClinicForm } from "@/components/admin/new-clinic-form";
import { getRootDomain } from "@/lib/tenant";

export const metadata: Metadata = { title: "New clinic · Platform admin" };

export default function NewClinicPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">New clinic</h1>
        <p className="mt-1 text-muted-foreground">
          Sets up the clinic, its package limits and a starter website, and invites the owner.
        </p>
      </div>
      <NewClinicForm rootDomain={getRootDomain()} />
    </div>
  );
}
