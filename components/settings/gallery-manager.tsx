"use client";

import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Camera, GripVertical, ImagePlus, Loader2, RefreshCw, Star, Trash2, Upload, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ImagePrepError, prepareImage } from "@/lib/settings/resize-image";
import { cn } from "@/lib/utils";
import { useSiteActions } from "./site-actions";

export type GalleryDraftItem = { caption: string; url: string };

type Props = {
  items: GalleryDraftItem[];
  max: number;
  /** Functional update: uploads finish while the owner keeps editing. */
  onChange: (update: (items: GalleryDraftItem[]) => GalleryDraftItem[]) => void;
  clinicName: string;
  /** True while photos are resizing or uploading (the editor holds Save). */
  onBusyChange?: (busy: boolean) => void;
};

type Pending = {
  id: string;
  name: string;
  preview: string;
  progress: number;
  status: "waiting" | "preparing" | "uploading" | "error";
  error?: string;
  /** Set when the upload replaces the photo in an existing tile. */
  replaceUrl?: string;
  replaceIndex?: number;
};

/** PUT straight to storage (signed URL), with upload progress. */
function putFile(url: string, headers: Record<string, string>, body: Blob, onProgress: (share: number) => void): Promise<boolean> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [key, value] of Object.entries(headers)) xhr.setRequestHeader(key, value);
    xhr.upload.onprogress = (event) => event.lengthComputable && onProgress(event.loaded / event.total);
    xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300);
    xhr.onerror = () => resolve(false);
    xhr.send(body);
  });
}

function hasFiles(event: DragEvent) {
  return Array.from(event.dataTransfer.types).includes("Files");
}

/**
 * Website settings > Gallery. Owners add many photos at once (picker or drag
 * and drop), each resized in the browser and uploaded straight to the
 * clinic-public bucket; then caption, reorder (drag, or the arrow buttons on
 * touch screens and keyboards), set the cover and delete. Changes go live
 * when the website is saved; removed photos are deleted from storage then.
 */
export function GalleryManager({ items, max, onChange, clinicName, onBusyChange }: Props) {
  const { requestImageUpload } = useSiteActions();
  const picker = useRef<HTMLInputElement>(null);
  const replacer = useRef<HTMLInputElement>(null);
  const replaceTarget = useRef<{ url: string; index: number } | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const running = useRef(false);
  const queue = useRef<{ file: File; id: string }[]>([]);

  const active = pending.filter((item) => item.status !== "error" && item.replaceUrl === undefined).length;
  const room = Math.max(0, max - items.length - active);

  const busy = pending.some((item) => item.status !== "error");
  useEffect(() => onBusyChange?.(busy), [busy, onBusyChange]);

  // Free the preview object URLs when the editor goes away.
  const previews = useRef(new Set<string>());
  useEffect(() => {
    const urls = previews.current;
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  function patch(id: string, next: Partial<Pending>) {
    setPending((current) => current.map((item) => (item.id === id ? { ...item, ...next } : item)));
  }

  function drop(id: string) {
    setPending((current) => {
      const gone = current.find((item) => item.id === id);
      if (gone) {
        URL.revokeObjectURL(gone.preview);
        previews.current.delete(gone.preview);
      }
      return current.filter((item) => item.id !== id);
    });
  }

  async function uploadOne(file: File, id: string, replace?: { url: string; index: number }) {
    try {
      patch(id, { status: "preparing" });
      const image = await prepareImage(file);
      patch(id, { status: "uploading", progress: 0 });
      const target = await requestImageUpload({ size: image.blob.size, type: image.type });
      if (!target.ok) return patch(id, { status: "error", error: target.message });
      const ok = await putFile(target.uploadUrl, target.headers, image.blob, (share) => patch(id, { progress: share }));
      if (!ok) return patch(id, { status: "error", error: "The upload failed. Check your connection and try again." });
      if (replace) {
        onChange((current) => {
          // Find the tile again: it may have moved while the photo uploaded.
          const at = current.findIndex((item, index) => (replace.url ? item.url === replace.url : index === replace.index && !item.url));
          if (at < 0) return current;
          return current.map((item, index) => (index === at ? { ...item, url: target.publicUrl } : item));
        });
      } else {
        onChange((current) => [...current, { caption: "", url: target.publicUrl }]);
      }
      drop(id);
    } catch (error) {
      patch(id, {
        status: "error",
        error: error instanceof ImagePrepError ? error.message : "The upload failed. Please try again.",
      });
    }
  }

  async function run() {
    if (running.current) return;
    running.current = true;
    // One at a time keeps the order the owner picked and spares slow connections.
    while (queue.current.length) {
      const next = queue.current.shift()!;
      await uploadOne(next.file, next.id);
    }
    running.current = false;
  }

  function addFiles(list: FileList | File[] | null | undefined) {
    const files = Array.from(list ?? []).filter((file) => file.type.startsWith("image/") || file.type === "");
    if (!files.length) return;
    const accepted = files.slice(0, room);
    setNotice(
      files.length > accepted.length
        ? room === 0
          ? `Your package includes up to ${max} gallery photos. Remove some to add more.`
          : `Only ${room} more photo${room === 1 ? "" : "s"} fit your package (${max} photos), so ${files.length - accepted.length} ${files.length - accepted.length === 1 ? "was" : "were"} skipped.`
        : null,
    );
    const entries = accepted.map((file) => {
      const preview = URL.createObjectURL(file);
      previews.current.add(preview);
      return { file, id: crypto.randomUUID(), preview };
    });
    setPending((current) => [
      ...current,
      ...entries.map(({ file, id, preview }) => ({ id, name: file.name, preview, progress: 0, status: "waiting" as const })),
    ]);
    queue.current.push(...entries.map(({ file, id }) => ({ file, id })));
    void run();
  }

  function replaceWith(file: File | undefined) {
    const target = replaceTarget.current;
    replaceTarget.current = null;
    if (!file || !target) return;
    const id = crypto.randomUUID();
    const preview = URL.createObjectURL(file);
    previews.current.add(preview);
    setPending((current) => [
      ...current,
      { id, name: file.name, preview, progress: 0, status: "waiting", replaceUrl: target.url, replaceIndex: target.index },
    ]);
    void uploadOne(file, id, target);
  }

  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= items.length) return;
    onChange((current) => {
      const next = [...current];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
  }

  function setCaption(index: number, caption: string) {
    onChange((current) => current.map((item, i) => (i === index ? { ...item, caption } : item)));
  }

  function remove(index: number) {
    onChange((current) => current.filter((_, i) => i !== index));
  }

  const replacing = (item: GalleryDraftItem, index: number) =>
    pending.find((p) => p.status !== "error" && p.replaceUrl !== undefined && (item.url ? p.replaceUrl === item.url : p.replaceIndex === index && !p.replaceUrl));

  return (
    <div
      className={cn("space-y-4 rounded-lg", dropActive && "outline-2 outline-offset-4 outline-dashed outline-primary")}
      onDragOver={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = room > 0 ? "copy" : "none";
        setDropActive(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropActive(false);
      }}
      onDrop={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setDropActive(false);
        addFiles(event.dataTransfer.files);
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">
          <span className={cn("font-medium", items.length > max && "text-destructive")}>
            {items.length} of {max} photos
          </span>
          {active > 0 && <span className="text-muted-foreground"> · uploading {active}</span>}
        </p>
        <Button type="button" size="sm" disabled={room === 0} onClick={() => picker.current?.click()}>
          <ImagePlus aria-hidden /> Add photos
        </Button>
        <input
          ref={picker}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
          multiple
          className="sr-only"
          aria-label="Add gallery photos"
          tabIndex={-1}
          onChange={(event) => {
            addFiles(event.target.files);
            event.target.value = "";
          }}
        />
        <input
          ref={replacer}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
          className="sr-only"
          aria-label="Replace gallery photo"
          tabIndex={-1}
          onChange={(event) => {
            replaceWith(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
      </div>

      {items.length > max && (
        <p role="alert" className="text-sm text-destructive">
          Your package includes up to {max} gallery photos. Remove {items.length - max} before saving.
        </p>
      )}
      {notice && (
        <p role="status" className="flex items-start gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <span className="flex-1">{notice}</span>
          <button type="button" aria-label="Dismiss" onClick={() => setNotice(null)}>
            <X className="size-4" aria-hidden />
          </button>
        </p>
      )}

      {items.length === 0 && pending.length === 0 ? (
        <button
          type="button"
          onClick={() => picker.current?.click()}
          className="flex w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-10 text-center text-sm text-muted-foreground hover:bg-muted/50"
        >
          <Upload className="size-6" aria-hidden />
          <span className="font-medium text-foreground">Drag photos here, or click to choose</span>
          <span>JPG, PNG or WebP. Phone photos are resized automatically.</span>
        </button>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {items.map((item, index) => {
            const busy = replacing(item, index);
            return (
              <li
                key={item.url ? `u:${item.url}` : `p:${index}:${item.caption}`}
                draggable
                onDragStart={(event) => {
                  setDragIndex(index);
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", String(index));
                }}
                onDragOver={(event) => {
                  if (dragIndex === null) return;
                  event.preventDefault();
                  setOverIndex(index);
                }}
                onDrop={(event) => {
                  if (dragIndex === null) return;
                  event.preventDefault();
                  move(dragIndex, index);
                  setDragIndex(null);
                  setOverIndex(null);
                }}
                onDragEnd={() => {
                  setDragIndex(null);
                  setOverIndex(null);
                }}
                className={cn(
                  "group flex flex-col overflow-hidden rounded-lg border bg-card",
                  dragIndex === index && "opacity-40",
                  overIndex === index && dragIndex !== null && dragIndex !== index && "ring-2 ring-primary",
                )}
              >
                <div className="relative aspect-[4/3] overflow-hidden bg-muted">
                  {busy ? (
                    <PendingPreview item={busy} />
                  ) : item.url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.url} alt={item.caption || `${clinicName} photo ${index + 1}`} className="absolute inset-0 size-full object-cover" draggable={false} />
                  ) : (
                    <button
                      type="button"
                      className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-xs text-muted-foreground hover:bg-muted/70"
                      onClick={() => {
                        replaceTarget.current = { url: "", index };
                        replacer.current?.click();
                      }}
                    >
                      <Camera className="size-6" aria-hidden />
                      Add a photo
                    </button>
                  )}
                  {index === 0 && (
                    <span className="absolute top-2 left-2 rounded bg-black/65 px-1.5 py-0.5 text-[11px] font-medium text-white">Cover</span>
                  )}
                  <span className="absolute top-2 right-2 hidden cursor-grab rounded bg-black/50 p-0.5 text-white sm:group-hover:block" aria-hidden>
                    <GripVertical className="size-4" />
                  </span>
                </div>
                <div className="space-y-2 p-2">
                  <Input
                    aria-label={`Caption for photo ${index + 1}`}
                    placeholder="Caption (optional)"
                    value={item.caption}
                    maxLength={80}
                    className="h-8 text-sm"
                    onChange={(event) => setCaption(index, event.target.value)}
                  />
                  <div className="flex items-center justify-between">
                    <IconButton label="Move earlier" disabled={index === 0} onClick={() => move(index, index - 1)}>
                      <ArrowLeft aria-hidden />
                    </IconButton>
                    <IconButton label="Move later" disabled={index === items.length - 1} onClick={() => move(index, index + 1)}>
                      <ArrowRight aria-hidden />
                    </IconButton>
                    <IconButton label="Make cover photo" disabled={index === 0} onClick={() => move(index, 0)}>
                      <Star aria-hidden />
                    </IconButton>
                    <IconButton
                      label="Replace photo"
                      disabled={!!busy}
                      onClick={() => {
                        replaceTarget.current = { url: item.url, index };
                        replacer.current?.click();
                      }}
                    >
                      <RefreshCw aria-hidden />
                    </IconButton>
                    <IconButton label="Delete photo" className="text-destructive" disabled={!!busy} onClick={() => remove(index)}>
                      <Trash2 aria-hidden />
                    </IconButton>
                  </div>
                </div>
              </li>
            );
          })}
          {pending
            .filter((item) => item.replaceUrl === undefined)
            .map((item) => (
              <li key={item.id} className="flex flex-col overflow-hidden rounded-lg border bg-card">
                <div className="relative aspect-[4/3] overflow-hidden bg-muted">
                  <PendingPreview item={item} />
                </div>
                <div className="flex items-start gap-2 p-2 text-xs">
                  <span className={cn("min-w-0 flex-1", item.status === "error" ? "text-destructive" : "truncate text-muted-foreground")}>
                    {item.status === "error" ? item.error : item.name}
                  </span>
                  {item.status === "error" && (
                    <button type="button" aria-label={`Dismiss ${item.name}`} onClick={() => drop(item.id)}>
                      <X className="size-4" aria-hidden />
                    </button>
                  )}
                </div>
              </li>
            ))}
          {room > 0 && (
            <li>
              <button
                type="button"
                onClick={() => picker.current?.click()}
                className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed text-sm text-muted-foreground hover:bg-muted/50"
              >
                <ImagePlus className="size-5" aria-hidden />
                Add or drop photos
              </button>
            </li>
          )}
        </ul>
      )}

      {pending
        .filter((item) => item.replaceUrl !== undefined && item.status === "error")
        .map((item) => (
          <p key={item.id} role="alert" className="flex items-start gap-2 text-sm text-destructive">
            <span className="flex-1">
              {item.name}: {item.error}
            </span>
            <button type="button" aria-label="Dismiss" onClick={() => drop(item.id)}>
              <X className="size-4" aria-hidden />
            </button>
          </p>
        ))}

      <p className="text-xs text-muted-foreground">
        The first photo is the cover and leads the gallery on your home page. Drag photos to reorder them. New photos and
        changes go live when you press Save; deleted photos are then removed from storage. Photos count toward your clinic&apos;s
        storage.
      </p>
    </div>
  );
}

function PendingPreview({ item }: { item: Pending }) {
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={item.preview} alt="" className="absolute inset-0 size-full object-cover opacity-50" />
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-3">
        {item.status === "error" ? (
          <span className="rounded bg-destructive px-2 py-0.5 text-xs font-medium text-white">Not uploaded</span>
        ) : (
          <>
            <Loader2 className="size-5 animate-spin text-foreground" aria-hidden />
            <span className="text-xs font-medium">
              {item.status === "waiting" ? "Waiting…" : item.status === "preparing" ? "Resizing…" : `Uploading ${Math.round(item.progress * 100)}%`}
            </span>
            {item.status === "uploading" && (
              <div className="h-1.5 w-3/4 overflow-hidden rounded-full bg-background/80" role="progressbar" aria-valuenow={Math.round(item.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full bg-primary transition-[width]" style={{ width: `${Math.round(item.progress * 100)}%` }} />
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}

function IconButton({
  label,
  className,
  children,
  ...props
}: { label: string; className?: string; children: ReactNode; disabled?: boolean; onClick: () => void }) {
  return (
    <Button type="button" size="icon" variant="ghost" className={cn("size-6 sm:size-7", className)} aria-label={label} title={label} {...props}>
      {children}
    </Button>
  );
}
