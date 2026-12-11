import { Suspense } from "react";
import type { Metadata } from "next";
import { FileText, Printer } from "lucide-react";

import { PrivacyContactForm } from "@/components/settings/privacy-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireStaffContext } from "@/lib/staff/context";

export const metadata: Metadata = { title: "Privacy (RA 10173)" };

export default function PrivacySettingsPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Privacy (RA 10173)</h1>
        <p className="mt-1 text-muted-foreground">
          Your Data Privacy Act paperwork: a Privacy Notice for reception and a Data Processing Agreement with VELTY
          Solutions, filled in with your clinic&apos;s details.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <Privacy />
      </Suspense>
    </div>
  );
}

async function Privacy() {
  const ctx = await requireStaffContext();
  if (ctx.role !== "owner") {
    return (
      <Card>
        <CardContent className="pt-6 text-sm text-muted-foreground">Only the clinic owner can change this.</CardContent>
      </Card>
    );
  }
  const dpo = ctx.theme.privacy;
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Data Protection Officer</CardTitle>
          <CardDescription>Printed on both documents as the contact for privacy questions and requests.</CardDescription>
        </CardHeader>
        <CardContent>
          <PrivacyContactForm dpoName={dpo?.dpoName ?? ""} dpoEmail={dpo?.dpoEmail ?? ""} dpoPhone={dpo?.dpoPhone ?? ""} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Print</CardTitle>
          <CardDescription>
            Templates to start from. Have your lawyer or DPO review them. Register your DPO with the National Privacy
            Commission when the NPC requires it for your clinic.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Doc
            href="/api/privacy/notice"
            title="Privacy Notice"
            text="Post it at reception and on your website. Tells patients what you collect, why, who sees it, and their rights."
            ready={!!dpo}
          />
          <Doc
            href="/api/privacy/dpa"
            title="Data Processing Agreement"
            text="Between your clinic and VELTY Solutions, which runs VELTY Care for you. Sign two copies; keep one."
            ready={!!dpo}
          />
        </CardContent>
      </Card>
    </>
  );
}

function Doc({ href, title, text, ready }: { href: string; title: string; text: string; ready: boolean }) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border p-4">
      <p className="flex items-center gap-2 font-semibold">
        <FileText className="size-4" aria-hidden /> {title}
      </p>
      <p className="flex-1 text-sm text-muted-foreground">{text}</p>
      {ready ? (
        <Button asChild variant="outline">
          <a href={href} target="_blank" rel="noreferrer">
            <Printer aria-hidden /> Open PDF
          </a>
        </Button>
      ) : (
        <p className="text-sm text-amber-700">Save the Data Protection Officer first.</p>
      )}
    </div>
  );
}
