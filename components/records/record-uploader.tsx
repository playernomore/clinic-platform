"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileUp, Loader2, X } from "lucide-react";

import { completeRecordUpload, requestRecordUpload } from "@/app/app/patients/[id]/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import {
  ACCEPT_ATTR,
  UPLOAD_RECORD_TYPES,
  checkFile,
  formatBytes,
  titleFromFileName,
  uploadErrorMessage,
  type UploadErrorReason,
} from "@/lib/records/rules";
import { cn } from "@/lib/utils";
import type { RecordType } from "@/types/database";

type Props = {
  patientId: string;
  usedBytes: number;
  quotaBytes: number;
  maxBytes: number;
  demo: boolean;
};

type Phase =
  | { kind: "idle" }
  | { kind: "uploading"; progress: number }
  | { kind: "saving" }
  | { kind: "done"; title: string }
  | { kind: "error"; reason: UploadErrorReason };

/**
 * Uploads a PDF or image straight from the browser to storage with a signed
 * URL (XHR, for a progress bar). The server checks type, size and the
 * clinic's quota before signing, and again after the upload.
 */
export function RecordUploader({ patientId, usedBytes, quotaBytes, maxBytes, demo }: Props) {
  const router = useRouter();
  const inputId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const xhr = useRef<XMLHttpRequest | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [recordType, setRecordType] = useState<RecordType>("lab_result");
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [dragging, setDragging] = useState(false);

  const busy = phase.kind === "uploading" || phase.kind === "saving";
  const percentUsed = Math.min(100, (usedBytes / quotaBytes) * 100);

  function choose(next: File | null) {
    if (!next) return;
    const check = checkFile(next, { used: usedBytes, quota: quotaBytes }, maxBytes);
    setFile(next);
    setTitle(titleFromFileName(next.name));
    if (next.type.startsWith("image/")) setRecordType("imaging");
    setPhase(check.ok ? { kind: "idle" } : { kind: "error", reason: check.reason });
  }

  function reset() {
    setFile(null);
    setTitle("");
    setPhase({ kind: "idle" });
    if (fileInput.current) fileInput.current.value = "";
  }

  async function upload() {
    if (!file || busy) return;
    const check = checkFile(file, { used: usedBytes, quota: quotaBytes }, maxBytes);
    if (!check.ok) return setPhase({ kind: "error", reason: check.reason });

    setPhase({ kind: "uploading", progress: 0 });
    const target = await requestRecordUpload({ patientId, size: file.size, type: file.type });
    if (!target.ok) return setPhase({ kind: "error", reason: target.reason });

    const sent = await new Promise<boolean>((resolve) => {
      const request = new XMLHttpRequest();
      xhr.current = request;
      request.open("PUT", target.url);
      Object.entries(target.headers).forEach(([name, value]) => request.setRequestHeader(name, value));
      request.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          setPhase({ kind: "uploading", progress: Math.round((event.loaded / event.total) * 100) });
        }
      };
      request.onload = () => resolve(request.status >= 200 && request.status < 300);
      request.onerror = () => resolve(false);
      request.onabort = () => resolve(false);
      request.send(file);
    });
    xhr.current = null;
    if (!sent) return setPhase({ kind: "error", reason: "upload_failed" });

    setPhase({ kind: "saving" });
    const saved = await completeRecordUpload({ patientId, path: target.path, recordType, title });
    if (!saved.ok) return setPhase({ kind: "error", reason: saved.reason });

    const savedTitle = title;
    reset();
    setPhase({ kind: "done", title: savedTitle });
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (!busy) choose(event.dataTransfer.files[0] ?? null);
        }}
        className={cn(
          "flex flex-col items-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition-colors",
          dragging ? "border-primary bg-primary/5" : "border-muted-foreground/25",
        )}
      >
        <FileUp className="size-8 text-muted-foreground" aria-hidden />
        <p className="text-sm">
          Drag a PDF or image here, or{" "}
          <label htmlFor={inputId} className="cursor-pointer font-medium text-primary underline-offset-4 hover:underline">
            choose a file
          </label>
        </p>
        <p className="text-xs text-muted-foreground">
          PDF, JPG, PNG or WebP, up to {formatBytes(maxBytes)}
          {demo && " in demo mode"}. Files go straight to secure storage.
        </p>
        <input
          ref={fileInput}
          id={inputId}
          type="file"
          accept={ACCEPT_ATTR}
          className="sr-only"
          disabled={busy}
          onChange={(event) => choose(event.target.files?.[0] ?? null)}
        />
      </div>

      {file && (
        <div className="grid gap-3 rounded-lg border p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div className="grid min-w-0 gap-1.5">
            <Label htmlFor={`${inputId}-title`}>Title</Label>
            <Input
              id={`${inputId}-title`}
              value={title}
              maxLength={160}
              onChange={(event) => setTitle(event.target.value)}
              disabled={busy}
            />
            <p className="truncate text-xs text-muted-foreground">
              {file.name} · {formatBytes(file.size)}
            </p>
          </div>
          <div className="grid gap-1.5 self-start">
            <Label htmlFor={`${inputId}-type`}>Type</Label>
            <NativeSelect
              id={`${inputId}-type`}
              value={recordType}
              onChange={(event) => setRecordType(event.target.value as RecordType)}
              disabled={busy}
            >
              {UPLOAD_RECORD_TYPES.map((type) => (
                <option key={type.value} value={type.value}>
                  {type.label}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex gap-2 self-start sm:mt-[1.375rem]">
            <Button onClick={upload} disabled={busy || !title.trim() || phase.kind === "error"}>
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : <FileUp aria-hidden />}
              {phase.kind === "saving" ? "Saving…" : phase.kind === "uploading" ? `${phase.progress}%` : "Upload"}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Remove file"
              onClick={() => {
                xhr.current?.abort();
                reset();
              }}
            >
              <X />
            </Button>
          </div>
          {phase.kind === "uploading" && (
            <div
              className="h-2 overflow-hidden rounded-full bg-muted sm:col-span-3"
              role="progressbar"
              aria-label="Upload progress"
              aria-valuenow={phase.progress}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div className="h-full bg-primary transition-[width]" style={{ width: `${phase.progress}%` }} />
            </div>
          )}
        </div>
      )}

      <p aria-live="polite" className="text-sm">
        {phase.kind === "error" && <span className="text-destructive">{uploadErrorMessage(phase.reason, maxBytes)}</span>}
        {phase.kind === "done" && (
          <span className="inline-flex items-center gap-1.5 text-emerald-700">
            <CheckCircle2 className="size-4" aria-hidden /> Saved “{phase.title}” to the chart.
          </span>
        )}
      </p>

      <div className="space-y-1">
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>Clinic storage</span>
          <span>
            {formatBytes(usedBytes)} of {formatBytes(quotaBytes)}
          </span>
        </div>
        <div
          className="h-1.5 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-label="Clinic storage used"
          aria-valuenow={Math.round(percentUsed)}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className={cn("h-full", percentUsed > 90 ? "bg-destructive" : "bg-primary")}
            style={{ width: `${percentUsed}%` }}
          />
        </div>
      </div>
    </div>
  );
}
