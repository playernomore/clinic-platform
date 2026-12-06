"use client";

import { useState } from "react";
import Image from "next/image";
import { Camera } from "lucide-react";

import type { GalleryItem } from "@/lib/theme";
import { GalleryLightbox } from "./gallery-lightbox";

/**
 * Photoshoot gallery. Photos open full screen on tap; items without a photo
 * render as branded placeholder tiles until real photos are uploaded.
 */
export function GalleryGrid({ items, clinicName }: { items: GalleryItem[]; clinicName: string }) {
  const photos = items.flatMap((item, index) =>
    item.url ? [{ url: item.url, caption: item.caption, alt: item.caption || `${clinicName} photo ${index + 1}`, index }] : [],
  );
  const [open, setOpen] = useState<number | null>(null);

  return (
    <>
      <ul className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {items.map((item, index) => {
          const photo = photos.findIndex((entry) => entry.index === index);
          return (
            <li key={`${item.url ?? item.caption}-${index}`} className={index % 5 === 0 ? "col-span-2 row-span-2" : undefined}>
              <figure className="group relative flex aspect-square h-full w-full overflow-hidden rounded-xl border">
                {item.url ? (
                  <button
                    type="button"
                    className="relative size-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--clinic-primary)]/50 focus-visible:ring-inset"
                    aria-label={`Open photo: ${photos[photo].alt}`}
                    onClick={() => setOpen(photo)}
                  >
                    <Image
                      src={item.url}
                      alt={photos[photo].alt}
                      fill
                      unoptimized
                      loading={index < 5 ? "eager" : "lazy"}
                      sizes={index % 5 === 0 ? "(min-width: 1024px) 50vw, 100vw" : "(min-width: 1024px) 25vw, 50vw"}
                      className="object-cover transition-transform group-hover:scale-105"
                    />
                  </button>
                ) : (
                  <div
                    className="flex h-full w-full items-center justify-center"
                    style={{
                      background: `linear-gradient(${135 + index * 40}deg, var(--clinic-accent), color-mix(in oklab, var(--clinic-primary) ${20 + (index % 3) * 15}%, var(--clinic-accent)))`,
                    }}
                  >
                    <Camera className="size-8 text-[var(--clinic-primary)]/60" aria-hidden />
                  </div>
                )}
                {item.caption && (
                  <figcaption className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent px-3 pt-6 pb-2 text-sm font-medium text-white">
                    {item.caption}
                  </figcaption>
                )}
              </figure>
            </li>
          );
        })}
      </ul>
      {open !== null && <GalleryLightbox photos={photos} start={open} onClose={() => setOpen(null)} />}
    </>
  );
}
