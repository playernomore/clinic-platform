import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CreditCard, Lock, ShieldCheck, Video } from "lucide-react";

import { UpgradeModal } from "@/components/upgrades/upgrade-modal";
import { VideoBoard } from "@/components/video/video-board";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { UPGRADE_CATALOG } from "@/lib/plans";
import { requireStaffContext, type StaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";
import { getClinicUpgradeState } from "@/lib/upgrades/clinic";
import { listClinicConsults, videoAvailability, videoEnabled } from "@/lib/video/data";

export const metadata: Metadata = { title: "Video consults" };

export default function VideoPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Video consults</h1>
        <p className="mt-1 text-muted-foreground">
          Patients who paid online and are waiting for a doctor by video. Doctors go online with the button at the top.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading video consults…</p>}>
        <Board />
      </Suspense>
    </div>
  );
}

async function Board() {
  const ctx = await requireStaffContext();
  const availability = videoAvailability(ctx);
  if (availability === "not_in_plan") return <Locked ctx={ctx} />;
  if (availability === "demo") {
    return (
      <Notice title="Video consults work on live clinics">
        In this demo, there is no payment or camera. On a real clinic, patients pick an online doctor on your website, pay
        through your own PayMongo account, and join a private video call.
      </Notice>
    );
  }
  if (availability === "not_ready") {
    return (
      <Notice title="Almost ready">
        VELTY Solutions is finishing the video setup for your clinic. You&apos;ll be able to switch it on here soon.
      </Notice>
    );
  }
  if (!(await videoEnabled(ctx))) {
    return (
      <Notice title="Video consults are off">
        {ctx.role === "owner" ? (
          <>
            Connect your PayMongo account and set your fee to switch them on.{" "}
            <Button asChild size="sm" className="ml-1">
              <Link href="/app/settings/video">Set up video consults</Link>
            </Button>
          </>
        ) : (
          "Ask the clinic owner to switch them on in Settings > Video consults."
        )}
      </Notice>
    );
  }
  const consults = await listClinicConsults(ctx, currentTime());
  return <VideoBoard initial={consults} clinician={ctx.role !== "secretary"} owner={ctx.role === "owner"} />;
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Video className="size-5" aria-hidden /> {title}
        </CardTitle>
        <CardDescription>{children}</CardDescription>
      </CardHeader>
    </Card>
  );
}

async function Locked({ ctx }: { ctx: StaffContext }) {
  const owner = ctx.role === "owner";
  const requested = owner && (await getClinicUpgradeState(ctx)).openRequests.some((row) => row.code === "addon_video_consult");
  const item = UPGRADE_CATALOG.addon_video_consult;
  const points = [
    { icon: Video, text: "A \"Doctors online now\" page on your clinic website. Patients pick a doctor and join a private video call." },
    { icon: CreditCard, text: "Patients pay first, by card, GCash or Maya, straight to your clinic's own PayMongo account." },
    { icon: ShieldCheck, text: "Telemedicine consent on every visit, doctor name and PRC shown, and calls are never recorded." },
    { icon: Lock, text: "Notes, e-Rx and certificates go in the same chart, and the patient gets them in their portal." },
  ];
  return (
    <Card className="max-w-2xl">
      <CardContent className="space-y-5 pt-6">
        <div>
          <p className="text-sm font-medium text-primary">{item.priceLabel} · included in Package B and C</p>
          <h2 className="text-xl font-semibold">{item.name}</h2>
        </div>
        <ul className="space-y-3">
          {points.map(({ icon: Icon, text }) => (
            <li key={text} className="flex gap-3 text-sm">
              <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
              {text}
            </li>
          ))}
        </ul>
        <UpgradeModal code="addon_video_consult" canRequest={owner} requested={requested} label={requested ? "Requested" : "Add Video Consults"} />
      </CardContent>
    </Card>
  );
}
