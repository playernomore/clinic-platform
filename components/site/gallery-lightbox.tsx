"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

type Photo = { url: string; caption: string; alt: string };

/**
 * Full-screen photo viewer for the public Gallery: arrow keys or buttons,
 * swipe on phones, Esc or the close button to leave. Focus returns to the
 * photo that opened it.
 */
export function GalleryLightbox({ photos, start, onClose }: { photos: Photo[]; start: number; onClose: () => void }) {
  const [index, setIndex] = useState(start);
  const closeButton = useRef<HTMLButtonElement>(null);
  const touchX = useRef<number | null>(null);
  const count = photos.length;
  const photo = photos[index];

  const go = (delta: number) => setIndex((current) => (current + delta + count) % count);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButton.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      opener?.focus?.();
    };
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
      else if (event.key === "ArrowRight") setIndex((current) => (current + 1) % count);
      else if (event.key === "ArrowLeft") setIndex((current) => (current - 1 + count) % count);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [count, onClose]);

  // Warm the next photo so swiping feels instant.
  const next = photos[(index + 1) % count];

  if (!photo) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Photo viewer"
      className="fixed inset-0 z-[60] flex flex-col bg-black/95 text-white"
      onClick={(event) => event.target === event.currentTarget && onClose()}
      onTouchStart={(event) => (touchX.current = event.touches[0]?.clientX ?? null)}
      onTouchEnd={(event) => {
        const startX = touchX.current;
        touchX.current = null;
        const endX = event.changedTouches[0]?.clientX;
        if (startX === null || endX === undefined || count < 2) return;
        if (Math.abs(endX - startX) > 50) go(endX < startX ? 1 : -1);
      }}
    >
      <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
        <span aria-live="polite">
          {index + 1} / {count}
        </span>
        <button ref={closeButton} type="button" aria-label="Close" onClick={onClose} className="rounded-full p-2 hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">
          <X className="size-6" aria-hidden />
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 sm:px-16" onClick={(event) => event.target === event.currentTarget && onClose()}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img key={photo.url} src={photo.url} alt={photo.alt} className="max-h-full max-w-full rounded object-contain select-none" draggable={false} />
        {count > 1 && (
          <>
            <button type="button" aria-label="Previous photo" onClick={() => go(-1)} className="absolute top-1/2 left-2 hidden -translate-y-1/2 rounded-full bg-white/10 p-2 hover:bg-white/25 sm:block focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">
              <ChevronLeft className="size-7" aria-hidden />
            </button>
            <button type="button" aria-label="Next photo" onClick={() => go(1)} className="absolute top-1/2 right-2 hidden -translate-y-1/2 rounded-full bg-white/10 p-2 hover:bg-white/25 sm:block focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">
              <ChevronRight className="size-7" aria-hidden />
            </button>
          </>
        )}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {next && next !== photo && <img src={next.url} alt="" className="hidden" aria-hidden />}
      </div>
      <p className="min-h-12 px-4 py-3 text-center text-sm text-white/90">{photo.caption}</p>
    </div>
  );
}
