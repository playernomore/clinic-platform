import { Suspense } from "react";
import type { Metadata } from "next";

import { SiteEditor } from "@/components/settings/site-editor";
import { Card, CardContent } from "@/components/ui/card";
import { draftFromTheme, siteFeatures } from "@/lib/settings/site";
import { requireStaffContext } from "@/lib/staff/context";

export const metadata: Metadata = { title: "Website settings" };

export default function SiteSettingsPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Your website</h1>
        <p className="mt-1 text-muted-foreground">
          Edit what patients see on your clinic website and booking page. Changes go live when you save.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading your website…</p>}>
        <Editor />
      </Suspense>
    </div>
  );
}

async function Editor() {
  const ctx = await requireStaffContext();
  if (ctx.role !== "owner") {
    return (
      <Card>
        <CardContent className="pt-6 text-sm text-muted-foreground">Only the clinic owner can edit the website.</CardContent>
      </Card>
    );
  }
  return (
    <SiteEditor
      // Remount with fresh data after a save or a clinic switch.
      key={`${ctx.clinic.id}:${hash(JSON.stringify(ctx.clinic.theme_config))}`}
      initial={draftFromTheme(ctx.theme)}
      tier={ctx.clinic.plan_tier}
      features={siteFeatures(ctx.clinic.plan_tier, ctx.clinic.max_doctors, ctx.clinic.max_branches)}
      siteUrl={`/sites/${ctx.clinic.slug}`}
      clinicName={ctx.clinic.name}
    />
  );
}

/** Small string hash (djb2) so the editor remounts when the saved website changes. */
function hash(text: string): string {
  let value = 5381;
  for (let i = 0; i < text.length; i++) value = ((value << 5) + value + text.charCodeAt(i)) | 0;
  return (value >>> 0).toString(36);
}
