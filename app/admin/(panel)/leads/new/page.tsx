import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { NewLeadForm } from "@/components/admin/lead-forms";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Add lead · VELTY Solutions Control Panel" };

export default function NewLeadPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href="/admin/leads">
          <ArrowLeft aria-hidden /> All leads
        </Link>
      </Button>
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Add a lead</h1>
        <p className="mt-1 text-muted-foreground">
          For referrals, walk-ins, calls and Facebook or Viber messages that didn&apos;t come through the website.
        </p>
      </div>
      <NewLeadForm />
    </div>
  );
}
