"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, Save } from "lucide-react";

import { saveNoteAction } from "@/app/app/consult/[appointmentId]/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  MAX_NOTE_CHARS,
  MAX_SECTION_CHARS,
  NOTE_TYPES,
  SOAP_SECTIONS,
  noteErrorMessage,
  type NoteType,
  type SoapNote,
} from "@/lib/consult/notes";
import { cn } from "@/lib/utils";

const EMPTY_SOAP: SoapNote = { subjective: "", objective: "", assessment: "", plan: "" };

const PLACEHOLDER: Record<Exclude<NoteType, "soap_note">, string> = {
  prescription: "Paracetamol 500 mg tablet\n#10\nSig: 1 tablet every 4 hours as needed for fever\n\nAmoxicillin 500 mg capsule\n#21\nSig: 1 capsule 3 times a day for 7 days",
  medical_cert: "",
};

export function NoteComposer({
  appointmentId,
  canComplete,
  certTemplate,
}: {
  appointmentId: string;
  /** The visit is in consult, so "Save & complete" is offered. */
  canComplete: boolean;
  certTemplate: string;
}) {
  const router = useRouter();
  const id = useId();
  const [type, setType] = useState<NoteType>("soap_note");
  const [soap, setSoap] = useState<SoapNote>(EMPTY_SOAP);
  const [bodies, setBodies] = useState<Record<Exclude<NoteType, "soap_note">, string>>({
    prescription: "",
    medical_cert: certTemplate,
  });
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const dirty =
    Object.values(soap).some((value) => value.trim()) ||
    bodies.prescription.trim() !== "" ||
    bodies.medical_cert.trim() !== certTemplate.trim();

  // Unsaved notes are kept in memory only (no browser storage for patient data),
  // so warn before the page is left.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function save(complete: boolean) {
    setError(null);
    setSaved(null);
    const note =
      type === "soap_note"
        ? { type, soap, title }
        : { type, body: bodies[type], title };
    startTransition(async () => {
      const result = await saveNoteAction({ appointmentId, note, complete });
      if (!result.ok) {
        setError(noteErrorMessage(result.reason));
        return;
      }
      const label = NOTE_TYPES.find((item) => item.value === type)!.title;
      setSaved(result.completed ? `${label} saved. Consult completed.` : `${label} saved.`);
      if (type === "soap_note") setSoap(EMPTY_SOAP);
      else setBodies((current) => ({ ...current, [type]: type === "medical_cert" ? certTemplate : "" }));
      setTitle("");
      router.refresh();
    });
  }

  const length =
    type === "soap_note" ? Object.values(soap).reduce((sum, value) => sum + value.length, 0) : bodies[type].length;

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Note type" className="inline-flex flex-wrap gap-1 rounded-lg bg-muted p-1">
        {NOTE_TYPES.map((item) => (
          <button
            key={item.value}
            type="button"
            role="tab"
            id={`${id}-tab-${item.value}`}
            aria-selected={type === item.value}
            aria-controls={`${id}-panel`}
            onClick={() => setType(item.value)}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground",
              type === item.value && "bg-background text-foreground shadow-xs",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-tab-${type}`} className="space-y-4">
        {type === "soap_note" ? (
          <div className="grid gap-4 md:grid-cols-2">
            {SOAP_SECTIONS.map((section) => (
              <div key={section.key} className="grid gap-1.5">
                <Label htmlFor={`${id}-${section.key}`}>
                  <span className="inline-flex size-5 items-center justify-center rounded bg-primary text-xs text-primary-foreground">
                    {section.label[0]}
                  </span>
                  {section.label}
                </Label>
                <Textarea
                  id={`${id}-${section.key}`}
                  value={soap[section.key]}
                  maxLength={MAX_SECTION_CHARS}
                  placeholder={section.hint}
                  rows={4}
                  className="min-h-24"
                  onChange={(event) => setSoap((current) => ({ ...current, [section.key]: event.target.value }))}
                />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-body`}>{type === "prescription" ? "Medicines and instructions" : "Certificate text"}</Label>
            <Textarea
              id={`${id}-body`}
              value={bodies[type]}
              maxLength={MAX_NOTE_CHARS}
              placeholder={PLACEHOLDER[type]}
              rows={type === "prescription" ? 8 : 10}
              className="min-h-40 font-mono text-sm"
              onChange={(event) => setBodies((current) => ({ ...current, [type]: event.target.value }))}
            />
            <p className="text-xs text-muted-foreground">
              After saving, use Print on the note to hand the patient a signed copy.
            </p>
          </div>
        )}

        <div className="grid gap-1.5 sm:max-w-sm">
          <Label htmlFor={`${id}-title`}>Title (optional)</Label>
          <Input
            id={`${id}-title`}
            value={title}
            maxLength={160}
            placeholder={NOTE_TYPES.find((item) => item.value === type)!.title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {canComplete && (
          <Button type="button" disabled={pending} onClick={() => save(true)}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <CheckCircle2 aria-hidden />}
            Save &amp; complete consult
          </Button>
        )}
        <Button type="button" variant={canComplete ? "outline" : "default"} disabled={pending} onClick={() => save(false)}>
          {pending && !canComplete ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />}
          Save note
        </Button>
        <span className="ml-auto text-xs text-muted-foreground tabular-nums">
          {length.toLocaleString()} characters
        </span>
      </div>
      <p aria-live="polite" className={cn("text-sm", error ? "text-destructive" : "text-emerald-700")}>
        {error ?? saved}
      </p>
    </div>
  );
}
