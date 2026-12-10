import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ShieldCheck } from "lucide-react";

import { SiteEditor } from "@/components/settings/site-editor";
import { Button } from "@/components/ui/button";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { getClinic } from "@/lib/admin/data";
import { clinicPublicUrl } from "@/lib/booking/manage-rules";
import { draftFromTheme, siteFeatures } from "@/lib/settings/site";
import { parseThemeConfig } from "@/lib/theme";
import { currentTime } from "@/lib/time";
import { adminRequestImageUploadAction, adminSaveSiteAction } from "./actions";

export const metadata: Metadata = { title: "Edit website · VELTY Solutions Control Panel" };

export default function AdminClinicSitePage({ params }: PageProps<"/admin/clinics/[clinicId]/site">) {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Suspense fallback={<p className="text-muted-foreground">Loading website…</p>}>
        <Editor params={params} />
      </Suspense>
    </div>
  );
}

async function Editor({ params }: { params: Promise<{ clinicId: string }> }) {
  const [{ clinicId }, admin] = await Promise.all([params, requirePlatformAdmin()]);
  const data = await getClinic(admin, clinicId, currentTime());
  if (!data) notFound();
  const { clinic } = data;
  const siteUrl = admin.mode === "demo" ? `/sites/${clinic.slug}` : clinicPublicUrl(clinic, "");

  return (
    <>
      <div>
        <Button asChild variant="ghost" size="sm" className="-ml-2">
          <Link href={`/admin/clinics/${clinic.id}`}>
            <ArrowLeft aria-hidden /> {clinic.name}
          </Link>
        </Button>
        <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">Edit website</h1>
        <p className="mt-1 text-muted-foreground">
          The same editor the clinic owner sees in Settings → Site. Changes go live when you save.
        </p>
        <p className="mt-3 flex items-start gap-2 rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          Every save is written to {clinic.name}&apos;s audit log as a VELTY staff change, with your email.
        </p>
      </div>
      <SiteEditor
        key={`${clinic.id}:${hash(JSON.stringify(clinic.theme_config))}`}
        initial={draftFromTheme(parseThemeConfig(clinic.theme_config))}
        tier={clinic.plan_tier}
        features={siteFeatures(clinic.plan_tier, clinic.max_doctors, clinic.max_branches)}
        siteUrl={siteUrl}
        clinicName={clinic.name}
        actions={{
          save: adminSaveSiteAction.bind(null, clinic.id),
          requestImageUpload: adminRequestImageUploadAction.bind(null, clinic.id),
        }}
      />
    </>
  );
}

/** Small string hash (djb2) so the editor remounts when the saved website changes. */
function hash(text: string): string {
  let value = 5381;
  for (let i = 0; i < text.length; i++) value = ((value << 5) + value + text.charCodeAt(i)) | 0;
  return (value >>> 0).toString(36);
}
