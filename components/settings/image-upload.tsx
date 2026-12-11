"use client";

import { useId, useRef, useState } from "react";
import { ImagePlus, Loader2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useSiteActions } from "./site-actions";
import { checkImage } from "@/lib/settings/site";
import { cn } from "@/lib/utils";

type Props = {
  value: string;
  onChange: (url: string) => void;
  label: string;
  className?: string;
  /** "logo" = small square with contain; "photo" = cover thumbnail. */
  variant?: "logo" | "photo";
};

/**
 * Picks a JPG/PNG/WebP, asks the server for a signed upload URL in the
 * clinic-public bucket and PUTs the file straight there (never through
 * Next.js). The public URL is saved with the website.
 */
export function ImageUpload({ value, onChange, label, className, variant = "photo" }: Props) {
  const { requestImageUpload } = useSiteActions();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File | undefined) {
    if (!file) return;
    setError(null);
    const problem = checkImage(file);
    if (problem) return setError(problem);
    setBusy(true);
    try {
      const target = await requestImageUpload({ size: file.size, type: file.type });
      if (!target.ok) return setError(target.message);
      const response = await fetch(target.uploadUrl, { method: "PUT", headers: target.headers, body: file });
      if (!response.ok) return setError("The upload failed. Please try again.");
      onChange(target.publicUrl);
    } catch {
      setError("The upload failed. Check your connection and try again.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex items-center gap-3">
        <div
          className={cn(
            "flex shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted",
            variant === "logo" ? "size-16" : "h-16 w-24",
          )}
        >
          {value ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={value} alt="" className={cn("size-full", variant === "logo" ? "object-contain" : "object-cover")} />
          ) : (
            <ImagePlus className="size-5 text-muted-foreground" aria-hidden />
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? <Loader2 className="animate-spin" aria-hidden /> : <ImagePlus aria-hidden />}
            {value ? "Replace" : "Upload"}
          </Button>
          {value && (
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => onChange("")}>
              <X aria-hidden /> Remove
            </Button>
          )}
        </div>
        <input
          id={inputId}
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          aria-label={label}
          onChange={(event) => upload(event.target.files?.[0])}
        />
      </div>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
