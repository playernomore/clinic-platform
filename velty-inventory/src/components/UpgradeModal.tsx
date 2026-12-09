import { CheckCircle2, QrCode } from "lucide-react";
import { useState, type FormEvent } from "react";

import { getApi } from "../lib/api";
import { PLANS } from "../lib/plans";
import type { Member, Store } from "../lib/types";
import { Modal } from "./Modal";

type Choice = "growth" | "multibranch" | "logbook_addon";

export function UpgradeModal({ store, member, onClose, onRequested }: {
  store: Store;
  member: Member;
  onClose: () => void;
  onRequested: () => void;
}) {
  const [choice, setChoice] = useState<Choice>("growth");
  const [reference, setReference] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const qr = import.meta.env.VITE_QRPH_IMAGE_URL;
  const isOwner = member.role === "owner";
  const api = getApi();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setState("busy");
    setError(null);
    try {
      await api.requestUpgrade(store.id, choice, reference.trim());
      setState("done");
      onRequested();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setState("idle");
    }
  }

  const options: { id: Choice; name: string; blurb: string; features: string[] }[] = [
    ...PLANS.filter((p) => p.tier !== "starter").map((p) => ({ id: p.tier as Choice, name: p.name, blurb: p.blurb, features: p.features })),
    { id: "logbook_addon", name: "Logbook add-on", blurb: "Keep your current plan", features: ["Senior/PWD logbook export", "Rx & antibiotic logbook export"] },
  ];

  return (
    <Modal title="Unlock logbook exports" onClose={onClose} wide>
      {state === "done" ? (
        <div className="space-y-2 py-6 text-center">
          <CheckCircle2 className="mx-auto size-10 text-teal-600" />
          <p className="font-medium">{api.demo ? "Unlocked for this demo." : "Request sent."}</p>
          {!api.demo && <p className="text-sm text-slate-600">Your VELTY rep activates the upgrade once the QR Ph payment is confirmed.</p>}
          <button type="button" className="btn-primary mt-2" onClick={onClose}>Done</button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <p className="text-sm text-slate-600">
            Monthly Senior Citizen / PWD and Prescription / Antibiotic logbooks are included in Growth and Multi-Branch, or as an add-on.
            Current plan: <strong className="capitalize">{store.plan_tier}</strong>.
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            {options.map((o) => (
              <label key={o.id} className={`cursor-pointer rounded-lg border p-3 text-sm ${choice === o.id ? "border-teal-600 ring-2 ring-teal-600/30" : "border-slate-200"}`}>
                <input type="radio" name="tier" className="sr-only" checked={choice === o.id} onChange={() => setChoice(o.id)} />
                <p className="font-semibold">{o.name}</p>
                <p className="text-xs text-slate-500">{o.blurb}</p>
                <ul className="mt-2 list-disc space-y-0.5 pl-4 text-xs text-slate-700">
                  {o.features.map((f) => <li key={f}>{f}</li>)}
                </ul>
              </label>
            ))}
          </div>
          <div className="flex flex-col items-center gap-3 rounded-lg bg-slate-50 p-4 sm:flex-row">
            {qr ? (
              // eslint-disable-next-line @next/next/no-img-element -- plain Vite app, not Next.js
              <img src={qr} alt="QR Ph code for VELTY Solutions" className="size-40 rounded bg-white p-1" />
            ) : (
              <div className="flex size-40 flex-col items-center justify-center rounded border border-dashed border-slate-300 bg-white text-center text-xs text-slate-500">
                <QrCode className="mb-1 size-10" />QR Ph code is provided by your VELTY rep
              </div>
            )}
            <div className="flex-1 space-y-2 text-sm">
              <p>Scan with any QR Ph app (GCash, Maya, or your bank), pay the amount quoted by your VELTY rep, then enter the reference number.</p>
              <label className="field">
                <span>Payment reference no.</span>
                <input className="input" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g. 1234 567 890" required={!api.demo} />
              </label>
            </div>
          </div>
          {!isOwner && <p className="text-sm text-amber-800">Only the store owner can request an upgrade.</p>}
          {error && <p className="rounded-md bg-red-50 p-2 text-sm text-red-800" role="alert">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>Not now</button>
            <button type="submit" className="btn-primary" disabled={!isOwner || state === "busy"}>{state === "busy" ? "Sending…" : "Send upgrade request"}</button>
          </div>
        </form>
      )}
    </Modal>
  );
}
