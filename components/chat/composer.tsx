"use client";

import { useId, useRef, useState } from "react";
import { Loader2, Paperclip, SendHorizontal, UserRound, X } from "lucide-react";

import { discardChatFile, requestChatUpload, sendChatMessage } from "@/app/app/chat/actions";
import { Button } from "@/components/ui/button";
import {
  CHAT_ACCEPT_ATTR,
  MAX_CHAT_BODY,
  chatFileErrorMessage,
  chatMimeOf,
  checkChatFile,
  type ChatFileError,
} from "@/lib/chat/rules";
import { formatBytes } from "@/lib/records/rules";
import { cn } from "@/lib/utils";
import { PatientPicker, type PickedPatient } from "./patient-picker";

type Upload =
  | { kind: "uploading"; name: string; size: number; progress: number }
  | { kind: "ready"; name: string; size: number; path: string };

type Props = {
  roomId: string;
  placeholder: string;
  maxBytes: number;
  usedBytes: number;
  quotaBytes: number;
  demo: boolean;
  onSent: () => void;
};

/**
 * Message box: Enter sends, Shift+Enter adds a line. A file uploads straight
 * to storage as soon as it is picked (signed URL, progress bar) and is sent
 * with the message.
 */
export function Composer({ roomId, placeholder, maxBytes, usedBytes, quotaBytes, demo, onSent }: Props) {
  const inputId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const xhr = useRef<XMLHttpRequest | null>(null);
  const [body, setBody] = useState("");
  const [patient, setPatient] = useState<PickedPatient | null>(null);
  const [picking, setPicking] = useState(false);
  const [upload, setUpload] = useState<Upload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const uploading = upload?.kind === "uploading";
  const canSend = !sending && !uploading && (body.trim().length > 0 || upload?.kind === "ready");

  function fail(reason: ChatFileError) {
    setUpload(null);
    setError(chatFileErrorMessage(reason, maxBytes));
    if (fileInput.current) fileInput.current.value = "";
  }

  async function choose(file: File | null) {
    if (!file || uploading) return;
    setError(null);
    if (upload?.kind === "ready") void discardChatFile(upload.path);
    const type = chatMimeOf(file);
    const check = checkChatFile({ size: file.size, type }, { used: usedBytes, quota: quotaBytes }, maxBytes);
    if (!check.ok) return fail(check.reason);

    setUpload({ kind: "uploading", name: file.name, size: file.size, progress: 0 });
    const target = await requestChatUpload({ size: file.size, type: file.type, name: file.name });
    if (!target.ok) return fail(target.reason);

    const sent = await new Promise<boolean>((resolve) => {
      const request = new XMLHttpRequest();
      xhr.current = request;
      request.open("PUT", target.url);
      Object.entries(target.headers).forEach(([name, value]) => request.setRequestHeader(name, value));
      request.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          setUpload({ kind: "uploading", name: file.name, size: file.size, progress: Math.round((event.loaded / event.total) * 100) });
        }
      };
      request.onload = () => resolve(request.status >= 200 && request.status < 300);
      request.onerror = () => resolve(false);
      request.onabort = () => resolve(false);
      request.send(new Blob([file], { type: target.headers["content-type"] }));
    });
    xhr.current = null;
    if (!sent) {
      void discardChatFile(target.path);
      return fail("upload_failed");
    }
    setUpload({ kind: "ready", name: file.name, size: file.size, path: target.path });
    text.current?.focus();
  }

  function clearFile() {
    if (upload?.kind === "uploading") xhr.current?.abort();
    if (upload?.kind === "ready") void discardChatFile(upload.path);
    setUpload(null);
    if (fileInput.current) fileInput.current.value = "";
  }

  async function send() {
    if (!canSend) return;
    setSending(true);
    setError(null);
    const file = upload?.kind === "ready" ? upload : null;
    const result = await sendChatMessage({
      roomId,
      body,
      patientId: patient?.id ?? null,
      filePath: file?.path ?? null,
      fileName: file?.name ?? null,
    });
    setSending(false);
    if (!result.ok) {
      if (file) setUpload(null); // the server removed the unsent file
      return setError(result.message);
    }
    setBody("");
    setPatient(null);
    setUpload(null);
    if (fileInput.current) fileInput.current.value = "";
    onSent();
    text.current?.focus();
  }

  return (
    <div
      className="space-y-2 border-t bg-background p-3"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        void choose(event.dataTransfer.files[0] ?? null);
      }}
    >
      {(patient || upload) && (
        <div className="flex flex-wrap gap-2">
          {patient && (
            <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-muted py-0.5 pr-1 pl-2 text-xs font-medium">
              <UserRound className="size-3" aria-hidden />
              <span className="truncate">{patient.name}</span>
              <button type="button" className="rounded-full p-0.5 hover:bg-background" aria-label="Remove patient tag" onClick={() => setPatient(null)}>
                <X className="size-3" aria-hidden />
              </button>
            </span>
          )}
          {upload && (
            <span className="relative inline-flex max-w-full items-center gap-2 overflow-hidden rounded-md border py-1 pr-1 pl-2 text-xs">
              {upload.kind === "uploading" && (
                <span className="absolute inset-y-0 left-0 bg-primary/10" style={{ width: `${upload.progress}%` }} aria-hidden />
              )}
              <Paperclip className="relative size-3" aria-hidden />
              <span className="relative truncate font-medium">{upload.name}</span>
              <span className="relative text-muted-foreground">
                {upload.kind === "uploading" ? `${upload.progress}%` : formatBytes(upload.size)}
              </span>
              <button type="button" className="relative rounded p-0.5 hover:bg-muted" aria-label="Remove file" onClick={clearFile}>
                <X className="size-3" aria-hidden />
              </button>
            </span>
          )}
        </div>
      )}

      {picking && (
        <div className="rounded-lg border p-3">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-medium">Tag a patient</p>
            <Button type="button" size="sm" variant="ghost" className="h-7" onClick={() => setPicking(false)}>
              Close
            </Button>
          </div>
          <PatientPicker
            autoFocus
            onPick={(picked) => {
              setPatient(picked);
              setPicking(false);
              text.current?.focus();
            }}
          />
        </div>
      )}

      <div className="flex items-end gap-2">
        <input
          ref={fileInput}
          id={inputId}
          type="file"
          accept={CHAT_ACCEPT_ATTR}
          className="sr-only"
          onChange={(event) => void choose(event.target.files?.[0] ?? null)}
        />
        <Button type="button" variant="ghost" size="sm" className="size-9 p-0" aria-label="Attach a file" title="Attach a file" onClick={() => fileInput.current?.click()} disabled={uploading}>
          <Paperclip aria-hidden />
        </Button>
        <Button type="button" variant="ghost" size="sm" className={cn("size-9 p-0", picking && "bg-accent")} aria-label="Tag a patient" title="Tag a patient" onClick={() => setPicking((open) => !open)}>
          <UserRound aria-hidden />
        </Button>
        <label htmlFor={`${inputId}-text`} className="sr-only">
          Message
        </label>
        <textarea
          ref={text}
          id={`${inputId}-text`}
          value={body}
          maxLength={MAX_CHAT_BODY}
          rows={1}
          placeholder={placeholder}
          onChange={(event) => {
            setBody(event.target.value);
            event.target.style.height = "auto";
            event.target.style.height = `${Math.min(event.target.scrollHeight, 160)}px`;
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void send();
            }
          }}
          className="max-h-40 min-h-9 flex-1 resize-none rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 md:text-sm"
        />
        <Button type="button" size="sm" className="size-9 p-0" aria-label="Send" onClick={() => void send()} disabled={!canSend}>
          {sending ? <Loader2 className="animate-spin" aria-hidden /> : <SendHorizontal aria-hidden />}
        </Button>
      </div>
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : (
        <p className="hidden text-xs text-muted-foreground sm:block">
          Enter to send, Shift+Enter for a new line. Files up to {formatBytes(maxBytes)}
          {demo && " in the demo"}: PDF, images, Word, Excel.
        </p>
      )}
    </div>
  );
}
