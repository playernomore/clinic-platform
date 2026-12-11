"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { CheckCircle2, FolderInput, Loader2, X } from "lucide-react";

import { saveChatFileToChartAction } from "@/app/app/chat/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { UPLOAD_RECORD_TYPES, titleFromFileName } from "@/lib/records/rules";
import { PatientPicker, type PickedPatient } from "./patient-picker";

/** "Save to patient chart" for a shared PDF or image: copies it into the patient's records. */
export function SaveToChart({
  messageId,
  fileName,
  isImage,
  taggedPatient,
}: {
  messageId: string;
  fileName: string;
  isImage: boolean;
  taggedPatient: PickedPatient | null;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [patient, setPatient] = useState<PickedPatient | null>(taggedPatient);
  const [recordType, setRecordType] = useState(isImage ? "imaging" : "lab_result");
  const [title, setTitle] = useState(titleFromFileName(fileName));
  const [result, setResult] = useState<{ ok: boolean; message: string; patientId?: string } | null>(null);
  const [pending, startTransition] = useTransition();

  function open() {
    setResult(null);
    setPatient(taggedPatient);
    setTitle(titleFromFileName(fileName));
    dialog.current?.showModal();
  }

  function save() {
    if (!patient) return;
    startTransition(async () => {
      const outcome = await saveChatFileToChartAction({ messageId, patientId: patient.id, recordType, title });
      setResult(
        outcome.ok
          ? { ok: true, message: `Saved to ${patient.name}'s chart.`, patientId: patient.id }
          : { ok: false, message: outcome.message },
      );
    });
  }

  return (
    <>
      <Button type="button" size="sm" variant="ghost" onClick={open} className="h-7 px-2 text-xs">
        <FolderInput aria-hidden /> Save to chart
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby={`chart-${messageId}`}
        className="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-xl border bg-background p-0 text-foreground shadow-xl backdrop:bg-black/40"
        onClick={(event) => {
          if (event.target === dialog.current) dialog.current?.close();
        }}
      >
        <div className="space-y-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 id={`chart-${messageId}`} className="text-lg font-semibold">
                Save to patient chart
              </h2>
              <p className="truncate text-sm text-muted-foreground">{fileName}</p>
            </div>
            <Button type="button" size="sm" variant="ghost" aria-label="Close" onClick={() => dialog.current?.close()}>
              <X aria-hidden />
            </Button>
          </div>

          {result?.ok ? (
            <div className="space-y-3">
              <p role="status" className="flex gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden /> {result.message}
              </p>
              <Button asChild variant="outline" className="w-full">
                <Link href={`/app/patients/${result.patientId}`}>Open chart</Link>
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {patient ? (
                <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
                  <span className="truncate font-medium">{patient.name}</span>
                  <Button type="button" size="sm" variant="ghost" className="h-7" onClick={() => setPatient(null)}>
                    Change
                  </Button>
                </div>
              ) : (
                <PatientPicker onPick={setPatient} autoFocus />
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor={`chart-type-${messageId}`}>Kind of record</Label>
                  <NativeSelect id={`chart-type-${messageId}`} value={recordType} onChange={(event) => setRecordType(event.target.value)}>
                    {UPLOAD_RECORD_TYPES.map((type) => (
                      <option key={type.value} value={type.value}>
                        {type.label}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`chart-title-${messageId}`}>Title</Label>
                  <Input id={`chart-title-${messageId}`} value={title} maxLength={160} onChange={(event) => setTitle(event.target.value)} />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                A copy goes into the patient&apos;s records and counts toward your storage. The chat file stays as it is.
              </p>
              {result && !result.ok && <p className="text-sm text-destructive">{result.message}</p>}
              <Button type="button" className="w-full" onClick={save} disabled={!patient || !title.trim() || pending}>
                {pending && <Loader2 className="animate-spin" aria-hidden />} Save to chart
              </Button>
            </div>
          )}
        </div>
      </dialog>
    </>
  );
}
