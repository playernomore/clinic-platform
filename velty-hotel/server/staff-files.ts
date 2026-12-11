// No imports: node --test loads this file directly (tests/staff-files.test.mjs).

/** Largest file staff can share in chat or the Files area. */
export const MAX_STAFF_FILE_BYTES = 20 * 1024 * 1024;

export type StaffFileKind = { mime: string; ext: string; inline: boolean };

const OFFICE: Record<string, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};
const TEXT: Record<string, string> = { txt: "text/plain; charset=utf-8", csv: "text/csv; charset=utf-8" };

function extensionOf(name: string): string {
  const m = /\.([a-z0-9]{1,8})$/i.exec(name);
  return m ? m[1].toLowerCase() : "";
}

/**
 * What a staff upload really is, from its first bytes (and, for Office and
 * text files, which share a signature with other formats, its extension).
 * Photos, PDF, Word / Excel / PowerPoint, plain text and CSV only: nothing a
 * browser would run.
 */
export function sniffStaffFile(bytes: Uint8Array, fileName: string): StaffFileKind | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  // Same signatures as sniffImage() in http.ts, plus GIF.
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mime: "image/jpeg", ext: "jpg", inline: true };
  if (bytes[0] === 0x89 && ascii(1, 4) === "PNG") return { mime: "image/png", ext: "png", inline: true };
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return { mime: "image/webp", ext: "webp", inline: true };
  if (ascii(4, 8) === "ftyp" && /^(heic|heix|mif1|msf1)$/.test(ascii(8, 12))) return { mime: "image/heic", ext: "heic", inline: true };
  if (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a") return { mime: "image/gif", ext: "gif", inline: true };
  if (ascii(0, 5) === "%PDF-") return { mime: "application/pdf", ext: "pdf", inline: false };
  const ext = extensionOf(fileName);
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04 && OFFICE[ext]) {
    return { mime: OFFICE[ext], ext, inline: false };
  }
  if (TEXT[ext] && bytes.length > 0) {
    const head = bytes.subarray(0, 8192);
    if (head.includes(0)) return null;
    return { mime: TEXT[ext], ext, inline: false };
  }
  return null;
}

/** A display name safe to store and to send back in Content-Disposition. */
export function cleanFileName(raw: string, ext: string): string {
  const base = (raw.split(/[\\/]/).pop() ?? "")
    .replace(/[\u0000-\u001f\u007f"<>|*?:]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const stem = base.replace(/\.[a-z0-9]{1,8}$/i, "").slice(0, 180).trim() || "file";
  return `${stem}.${ext}`;
}

/** `attachment` / `inline` header with an ASCII fallback and the UTF-8 name. */
export function contentDisposition(name: string, inline: boolean): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
