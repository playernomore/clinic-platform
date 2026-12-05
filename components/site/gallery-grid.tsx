import Image from "next/image";
import { Camera } from "lucide-react";

import type { GalleryItem } from "@/lib/theme";

/**
 * Photoshoot gallery. Items without a photo render as branded placeholder
 * tiles until real photos are uploaded to the clinic-public bucket.
 */
export function GalleryGrid({ items }: { items: GalleryItem[] }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      {items.map((item, index) => (
        <li
          key={`${item.caption}-${index}`}
          className={index % 5 === 0 ? "col-span-2 row-span-2" : undefined}
        >
          <figure className="group relative flex aspect-square h-full w-full overflow-hidden rounded-xl border">
            {item.url ? (
              <Image
                src={item.url}
                alt={item.caption}
                fill
                unoptimized
                sizes="(min-width: 1024px) 25vw, 50vw"
                className="object-cover transition-transform group-hover:scale-105"
              />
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
            <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent px-3 pt-6 pb-2 text-sm font-medium text-white">
              {item.caption}
            </figcaption>
          </figure>
        </li>
      ))}
    </ul>
  );
}
