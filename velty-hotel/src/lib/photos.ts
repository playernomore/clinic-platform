import { apiUrl } from "./api";

/** Public URL for a room photo key. */
export function photoUrl(key: string): string {
  return apiUrl(`/api/photo?key=${encodeURIComponent(key)}`);
}

/**
 * Shrinks a phone photo to at most 1600 px on the long side as JPEG before
 * upload, to save the property's storage. Falls back to the original file
 * when the browser can't decode it.
 */
export async function shrinkPhoto(file: File, maxSide = 1600): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.type === "image/jpeg" && file.size < 1_500_000) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    return blob ?? file;
  } catch {
    return file;
  }
}
