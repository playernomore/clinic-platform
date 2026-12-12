"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { CheckCircle2, Clock, Loader2, ShieldCheck, Video } from "lucide-react";

import { VideoCall } from "@/components/video/video-call";
import { CONSENT_POINTS, PATIENT_POLL_MS, formatPeso, type PatientRoomView } from "@/lib/video/rules";
import { joinRoomAction, roomConsentAction, roomStatusAction } from "../../actions";

type Props = {
  token: string;
  initial: PatientRoomView;
  onlineHref: string;
  bookHref: string;
  cancelled: boolean;
};

const buttonClass =
  "inline-flex h-11 items-center justify-center gap-2 rounded-md bg-[var(--clinic-primary)] px-6 font-semibold text-white disabled:opacity-60";

/**
 * 035: the patient's page after paying: payment check, place in line, camera
 * check, then the call when the doctor starts it. Keep this tab open.
 */
export function WaitingRoom({ token, initial, onlineHref, bookHref, cancelled }: Props) {
  const [view, setView] = useState(initial);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [left, setLeft] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const refresh = useCallback(() => {
    void roomStatusAction(token).then((next) => {
      if (next) setView(next);
    });
  }, [token]);

  const live = !authToken && !left && ["pending_payment", "waiting", "in_call"].includes(view.status);
  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(refresh, PATIENT_POLL_MS);
    return () => window.clearInterval(timer);
  }, [live, refresh]);

  const join = () =>
    startTransition(async () => {
      setMessage(null);
      const result = await joinRoomAction(token);
      if (result.ok) setAuthToken(result.authToken);
      else setMessage(result.message);
    });

  const doctor = view.doctorName ? `${view.doctorName}${view.doctorPrc ? ` (PRC No. ${view.doctorPrc})` : ""}` : "the doctor";

  if (authToken) {
    return (
      <div className="space-y-3">
        <h1 className="text-xl font-bold">Video consultation with {doctor}</h1>
        <VideoCall
          authToken={authToken}
          onLeft={() => {
            setAuthToken(null);
            setLeft(true);
            refresh();
          }}
        />
        <p className="text-xs text-muted-foreground">This call is private and not recorded.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Your video consultation</h1>
        <p className="mt-1 text-muted-foreground">
          {view.clinicName} · with {doctor}
        </p>
      </div>

      <div className="rounded-lg border bg-background p-6">
        {view.status === "pending_payment" &&
          (cancelled ? (
            <Status icon="clock" title="Payment not completed">
              Your consultation is not booked yet.{" "}
              <a className="font-medium underline underline-offset-4" href={onlineHref}>
                Start again
              </a>
              .
            </Status>
          ) : (
            <Status icon="spin" title="Checking your payment…">
              This takes a few seconds after you pay. Keep this page open.
            </Status>
          ))}

        {view.status === "expired" && (
          <Status icon="clock" title="This request has expired">
            No payment was received.{" "}
            <a className="font-medium underline underline-offset-4" href={onlineHref}>
              See who is online
            </a>{" "}
            to try again.
          </Status>
        )}

        {(view.status === "waiting" || view.status === "in_call") && view.needsConsent && (
          <div className="space-y-3">
            <h2 className="flex items-center gap-2 font-semibold">
              <ShieldCheck className="size-5" aria-hidden /> Before your video consultation
            </h2>
            <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              {CONSENT_POINTS.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
            <button
              type="button"
              className={buttonClass}
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  if (await roomConsentAction(token)) setView((v) => ({ ...v, needsConsent: false }));
                  else setMessage("Please try again.");
                })
              }
            >
              I agree
            </button>
          </div>
        )}

        {view.status === "waiting" && !view.needsConsent && (
          <Status icon="spin" title={view.feePhp && view.source === "on_demand" ? `Paid ${formatPeso(view.feePhp)}. You're in line.` : "You're in line."}>
            {view.ahead > 0
              ? `${view.ahead} patient${view.ahead === 1 ? "" : "s"} ahead of you. `
              : "You're next. "}
            The call starts here when {doctor} is ready. Keep this page open, and allow your camera and microphone when asked.
            {view.acceptMinutes
              ? ` If no doctor takes your call within ${view.acceptMinutes} minutes, the clinic will refund you.`
              : ""}
          </Status>
        )}

        {view.status === "in_call" && !view.needsConsent && !left && (
          <div className="space-y-3">
            <Status icon="video" title="The doctor is ready">
              Tap Join, then allow your camera and microphone.
            </Status>
            <button type="button" className={buttonClass} disabled={pending} onClick={join}>
              {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Video className="size-4" aria-hidden />} Join video call
            </button>
          </div>
        )}

        {(view.status === "completed" || (left && view.status === "in_call")) && (
          <Status icon="done" title={view.status === "completed" ? "Your consultation has ended" : "You left the call"}>
            {view.status === "in_call" ? (
              <>
                The doctor is still in the call.{" "}
                <button type="button" className="font-medium underline underline-offset-4" onClick={() => setLeft(false)}>
                  Join again
                </button>
                .
              </>
            ) : (
              "Your prescription, lab request or certificate will be sent by the clinic, usually through your patient portal link."
            )}
          </Status>
        )}

        {(view.status === "refund_due" || view.status === "refunded") && (
          <Status icon="clock" title={view.status === "refunded" ? "Your payment was refunded" : "Sorry, no doctor could take your call"}>
            {view.status === "refunded"
              ? "The refund was sent to how you paid. Banks and e-wallets can take a few days to show it."
              : "The clinic will refund your payment in full. You can also "}
            {view.status === "refund_due" && (
              <a className="font-medium underline underline-offset-4" href={bookHref}>
                book a clinic visit
              </a>
            )}
            {view.status === "refund_due" && "."}
          </Status>
        )}

        {view.status === "cancelled" && (
          <Status icon="clock" title="This video link is no longer active">
            Please contact the clinic.
          </Status>
        )}

        {message && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {message}
          </p>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        Keep this link private: it opens your consultation. In an emergency, go to the nearest hospital or call 911.
      </p>
    </div>
  );
}

function Status({ icon, title, children }: { icon: "spin" | "clock" | "video" | "done"; title: string; children: React.ReactNode }) {
  const Icon = icon === "spin" ? Loader2 : icon === "video" ? Video : icon === "done" ? CheckCircle2 : Clock;
  return (
    <div className="flex items-start gap-3">
      <Icon className={`mt-0.5 size-5 shrink-0 text-[var(--clinic-primary)] ${icon === "spin" ? "animate-spin" : ""}`} aria-hidden />
      <div>
        <h2 className="font-semibold">{title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{children}</p>
      </div>
    </div>
  );
}
