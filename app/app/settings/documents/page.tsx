import { Suspense } from "react";
import type { Metadata } from "next";

import { BrandingUpload, DoctorProfileForm, RxDetailsForm } from "@/components/settings/documents-forms";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isClinician } from "@/lib/consult/notes";
import { canEditProfile, letterheadContact, listDoctorProfiles } from "@/lib/settings/documents";
import { requireStaffContext } from "@/lib/staff/context";

export const metadata: Metadata = { title: "Rx & certificates" };

export default function DocumentsSettingsPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Rx &amp; certificates</h1>
        <p className="mt-1 text-muted-foreground">
          What prints on e-prescriptions, lab requests and medical certificates: your letterhead, each doctor&apos;s
          PRC, PTR and S2 numbers, and their signature.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <Documents />
      </Suspense>
    </div>
  );
}

async function Documents() {
  const ctx = await requireStaffContext();
  if (!isClinician(ctx.role)) {
    return (
      <Card>
        <CardContent className="pt-6 text-sm text-muted-foreground">Only doctors and the clinic owner can change this.</CardContent>
      </Card>
    );
  }
  const owner = ctx.role === "owner";
  const contact = letterheadContact(ctx);
  const profiles = (await listDoctorProfiles(ctx)).filter((profile) => canEditProfile(ctx, profile));

  return (
    <>
      {owner && (
        <Card>
          <CardHeader>
            <CardTitle>Letterhead</CardTitle>
            <CardDescription>Printed at the top of every document. Blank fields use your website contact details.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6 md:grid-cols-2">
            <RxDetailsForm address={ctx.clinic.clinic_address ?? ""} phone={ctx.clinic.clinic_phone ?? ""} />
            <BrandingUpload
              kind="logo"
              hasImage={!!contact.logoPath}
              label="Letterhead logo"
              hint="PNG or JPG, under 2 MB. A wide logo on a white background prints best."
            />
          </CardContent>
        </Card>
      )}

      {profiles.map((profile) => (
        <Card key={profile.memberId}>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2">
              {profile.displayName ?? profile.email ?? "Doctor"}
              <Badge variant="outline">{profile.role === "owner" ? "Owner" : "Doctor"}</Badge>
              {profile.userId === ctx.userId && <Badge variant="secondary">You</Badge>}
            </CardTitle>
            <CardDescription>
              {profile.email ?? "Printed under the signature line."}
              {!profile.prcNumber && " · PRC license number missing"}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6 md:grid-cols-[3fr_2fr]">
            <DoctorProfileForm
              profile={{
                memberId: profile.memberId,
                displayName: profile.displayName ?? "",
                prcNumber: profile.prcNumber ?? "",
                ptrNumber: profile.ptrNumber ?? "",
                s2Number: profile.s2Number ?? "",
                specialty: profile.specialty ?? "",
              }}
            />
            <BrandingUpload
              kind="signature"
              memberId={profile.memberId}
              hasImage={!!profile.signaturePath}
              label="E-signature"
              hint="Sign on white paper, take a photo, crop it tight. Only you and the owner can see this image."
            />
          </CardContent>
        </Card>
      ))}
    </>
  );
}
