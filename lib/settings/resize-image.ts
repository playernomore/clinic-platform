/**
 * Browser-only: shrinks a photo before it is uploaded to the clinic-public
 * bucket. Phone photos (often 8-12 MB) come out around 0.3-1.5 MB, so they
 * fit the 5 MB bucket limit and the public site loads fast. Re-encoding also
 * drops EXIF data such as GPS location.
 */

export const GALLERY_MAX_EDGE = 2400;
const MAX_BYTES = 5 * 1024 * 1024;

export type PreparedImage = { blob: Blob; type: "image/webp" | "image/jpeg"; width: number; height: number };

export class ImagePrepError extends Error {}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

async function decode(file: File): Promise<ImageBitmap> {
  try {
    // Applies the EXIF orientation, so portrait phone photos stay upright.
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new ImagePrepError("This file could not be read as a photo. Use a JPG, PNG or WebP image.");
  }
}

export async function prepareImage(file: File, maxEdge = GALLERY_MAX_EDGE): Promise<PreparedImage> {
  if (!file.type.startsWith("image/")) throw new ImagePrepError("Only photos can be added (JPG, PNG or WebP).");
  if (file.size > 40 * 1024 * 1024) throw new ImagePrepError("This photo is over 40 MB. Pick a smaller one.");

  const bitmap = await decode(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new ImagePrepError("Your browser could not process this photo.");
  context.imageSmoothingQuality = "high";

  for (const quality of [0.85, 0.75, 0.6]) {
    context.clearRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    // WebP keeps transparency; browsers without a WebP encoder return PNG, so fall back to JPEG.
    let blob = await toBlob(canvas, "image/webp", quality);
    let type: PreparedImage["type"] = "image/webp";
    if (!blob || blob.type !== "image/webp") {
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
      context.drawImage(bitmap, 0, 0, width, height);
      blob = await toBlob(canvas, "image/jpeg", quality);
      type = "image/jpeg";
    }
    if (blob && blob.size <= MAX_BYTES) {
      bitmap.close();
      return { blob, type, width, height };
    }
  }
  bitmap.close();
  throw new ImagePrepError("This photo is still over 5 MB after resizing. Pick a smaller one.");
}
