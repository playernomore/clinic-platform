import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";

import { PayMongoConnect, RefundList, VideoSettingsForm, type RefundRow } from "@/components/video/video-settings-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { clinicPublicUrl } from "@/lib/booking/manage-rules";
import { requireStaffContext } from "@/lib/staff/context";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOwnerVideoSettings, videoAvailability } from "@/lib/video/data";

export const metadata: Metadata = { title: "Video consults" };

export default function VideoSettingsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Video consults</h1>
        <p className="mt-1 text-muted-foreground">
          Patients see which doctors are online, pay your clinic first, then join a private video call. Calls are never
          recorded.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <Settings />
      </Suspense>
    </div>
  );
}

async function Settings() {
  const ctx = await requireStaffContext();
  if (ctx.role !== "owner") {
    return (
      <Card>
        <CardContent className="pt-6 text-sm text-muted-foreground">Only the clinic owner can manage video consults.</CardContent>
      </Card>
    );
  }
  const availability = videoAvailability(ctx);
  if (availability !== "ready") {
    const text =
      availability === "not_in_plan"
        ? "Video consults are included in Package B and C, or ₱490/mo on Package A."
        : availability === "demo"
          ? "Video consults work on live clinics (no payments or cameras in the demo)."
          : "VELTY Solutions is finishing the video setup. You'll be able to switch it on here soon.";
    return (
      <Card>
        <CardHeader>
          <CardTitle>Not available yet</CardTitle>
          <CardDescription>{text}</CardDescription>
        </CardHeader>
        {availability === "not_in_plan" && (
          <CardContent>
            <Button asChild size="sm">
              <Link href="/app/video">See what&apos;s included</Link>
            </Button>
          </CardContent>
        )}
      </Card>
    );
  }

  const settings = await getOwnerVideoSettings(ctx);
  const db = createAdminClient();
  const [{ data: clinic }, { data: due }] = await Promise.all([
    db.from("clinics").select("slug, custom_domain").eq("id", ctx.clinic.id).single(),
    db
      .from("video_consults")
      .select("id, full_name, fee_php, refund_reason, paid_at, paymongo_payment_id")
      .eq("clinic_id", ctx.clinic.id)
      .eq("status", "refund_due")
      .order("paid_at", { ascending: true })
      .limit(50),
  ]);
  const refunds: RefundRow[] = (due ?? []).map((row) => ({
    id: row.id,
    name: row.full_name,
    feePhp: Number(row.fee_php ?? 0),
    reason: row.refund_reason,
    paidAt: row.paid_at,
    canRefund: !!row.paymongo_payment_id && settings.payMongo.connected,
  }));
  const publicUrl = clinicPublicUrl(clinic ?? { slug: ctx.clinic.slug, custom_domain: null }, "/online");

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>1. Connect your PayMongo account</CardTitle>
          <CardDescription>
            Patients pay your clinic directly by card, GCash or Maya (whatever your PayMongo account has switched on).
            VELTY Solutions never holds the money.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <PayMongoConnect payMongo={settings.payMongo} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>2. Fee and switch</CardTitle>
          <CardDescription>
            Your page: <a className="underline underline-offset-4" href={publicUrl} target="_blank" rel="noreferrer">{publicUrl}</a>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <VideoSettingsForm settings={settings} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>3. Doctors go online</CardTitle>
          <CardDescription>
            Each doctor adds their PRC number (Settings &gt; Rx &amp; certs), then taps <strong>Go online</strong> at the top
            of VELTY Care. They show as online only while VELTY Care is open on their computer or phone.
          </CardDescription>
        </CardHeader>
      </Card>
      <Card id="refunds">
        <CardHeader>
          <CardTitle>Refunds due</CardTitle>
          <CardDescription>Patients who paid but were not seen in time, or whom a doctor declined.</CardDescription>
        </CardHeader>
        <CardContent>
          <RefundList rows={refunds} />
        </CardContent>
      </Card>
    </>
  );
}
