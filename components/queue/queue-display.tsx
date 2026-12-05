"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Maximize, Volume2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { formatManilaTime } from "@/lib/format";
import { sortQueue, ticketLabel, type QueueItem } from "@/lib/queue/rules";
import { useLiveQueue } from "./use-live-queue";

type Props = {
  clinicId: string;
  clinicName: string;
  mode: "supabase" | "demo";
  initialItems: QueueItem[];
  serverTime: string;
  branch: string | null;
  /** Branch name -> ticket prefix, for multi-branch clinics. */
  prefixes: Record<string, string>;
  primaryColor: string;
};

/**
 * Waiting-room TV. Shows ticket numbers and doctors only, never patient
 * names (RA 10173). A soft chime plays when a new number is called, once the
 * screen has been tapped (browsers block sound until then).
 */
export function QueueDisplay(props: Props) {
  const { items, now } = useLiveQueue({
    clinicId: props.clinicId,
    mode: props.mode,
    initialItems: props.initialItems,
    serverTime: props.serverTime,
  });
  const [soundOn, setSoundOn] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const seen = useRef<Set<string> | null>(null);

  const here = items.filter((item) => !props.branch || item.branch === props.branch);
  const serving = sortQueue(here.filter((item) => item.status === "in_consult"), "in_consult");
  const next = sortQueue(here.filter((item) => item.status === "waiting"), "waiting");

  const servingKey = serving.map((item) => item.id).join(",");
  useEffect(() => {
    const ids = new Set(servingKey ? servingKey.split(",") : []);
    const previous = seen.current;
    seen.current = ids;
    if (!previous || !soundOn || !audio.current) return;
    if ([...ids].some((id) => !previous.has(id))) chime(audio.current);
  }, [servingKey, soundOn]);

  function enableSound() {
    audio.current ??= new AudioContext();
    void audio.current.resume();
    setSoundOn(true);
    chime(audio.current);
  }

  function fullscreen() {
    enableSound();
    void document.documentElement.requestFullscreen?.().catch(() => undefined);
  }

  const label = (item: QueueItem) =>
    ticketLabel(item.queueNumber, item.branch ? (props.prefixes[item.branch] ?? null) : null);

  return (
    <div
      className="fixed inset-0 z-[60] flex flex-col overflow-hidden bg-slate-950 text-white"
      style={{ ["--brand" as string]: props.primaryColor }}
    >
      <header className="flex items-center justify-between gap-4 border-b border-white/10 px-8 py-5">
        <div>
          <p className="text-3xl font-bold tracking-tight">{props.clinicName}</p>
          {props.branch && <p className="text-lg text-white/70">{props.branch} branch</p>}
        </div>
        <div className="flex items-center gap-3">
          <p className="font-mono text-4xl tabular-nums" aria-label="Current time">
            {formatManilaTime(new Date(now).toISOString())}
          </p>
          <div className="flex gap-1 opacity-40 transition-opacity hover:opacity-100 focus-within:opacity-100">
            {!soundOn && (
              <Button size="icon" variant="ghost" className="text-white hover:bg-white/10" onClick={enableSound} aria-label="Turn on chime">
                <Volume2 />
              </Button>
            )}
            <Button size="icon" variant="ghost" className="text-white hover:bg-white/10" onClick={fullscreen} aria-label="Full screen">
              <Maximize />
            </Button>
            <Button size="icon" variant="ghost" className="text-white hover:bg-white/10" asChild>
              <Link href="/app/queue" aria-label="Back to front desk">
                <ArrowLeft />
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="grid min-h-0 flex-1 gap-6 overflow-hidden p-8 lg:grid-cols-[3fr_2fr]">
        <section aria-labelledby="now-serving" className="flex min-h-0 flex-col">
          <h1 id="now-serving" className="mb-4 text-2xl font-semibold uppercase tracking-widest text-white/70">
            Now serving
          </h1>
          {serving.length === 0 ? (
            <p className="flex flex-1 items-center justify-center rounded-3xl border border-white/10 text-3xl text-white/50">
              Please wait for your number
            </p>
          ) : (
            <ul className="grid min-h-0 flex-1 auto-rows-fr gap-4 sm:grid-cols-2" aria-live="polite">
              {serving.slice(0, 6).map((item) => (
                <li
                  key={item.id}
                  className="flex min-h-0 flex-col items-center justify-center rounded-3xl p-4 text-center"
                  style={{ backgroundColor: "var(--brand)" }}
                >
                  <span className="font-mono text-[clamp(3rem,7vw,7.5rem)] leading-none font-bold whitespace-nowrap tabular-nums">
                    {label(item)}
                  </span>
                  <span className="mt-3 text-2xl font-medium">{item.doctor ?? "Consultation room"}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="up-next" className="flex min-h-0 flex-col">
          <h2 id="up-next" className="mb-4 text-2xl font-semibold uppercase tracking-widest text-white/70">
            Up next
          </h2>
          {next.length === 0 ? (
            <p className="rounded-3xl border border-white/10 p-8 text-center text-2xl text-white/50">No one waiting</p>
          ) : (
            <ol className="grid grid-cols-3 gap-3">
              {next.slice(0, 12).map((item) => (
                <li
                  key={item.id}
                  className="rounded-2xl bg-white/10 py-5 text-center font-mono text-[clamp(1.75rem,3vw,3rem)] font-bold whitespace-nowrap tabular-nums"
                >
                  {label(item)}
                </li>
              ))}
            </ol>
          )}
          {next.length > 12 && <p className="mt-3 text-xl text-white/60">+{next.length - 12} more waiting</p>}
        </section>
      </main>

      <footer className="border-t border-white/10 px-8 py-4 text-center text-lg text-white/60">
        Please listen for your number. For your privacy, names are not shown on this screen.
      </footer>
    </div>
  );
}

function chime(context: AudioContext) {
  const start = context.currentTime;
  [880, 660].forEach((frequency, i) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = frequency;
    oscillator.type = "sine";
    gain.gain.setValueAtTime(0.0001, start + i * 0.35);
    gain.gain.exponentialRampToValueAtTime(0.3, start + i * 0.35 + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + i * 0.35 + 0.6);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(start + i * 0.35);
    oscillator.stop(start + i * 0.35 + 0.65);
  });
}
