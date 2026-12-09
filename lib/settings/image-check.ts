import "server-only";

import { inflateSync } from "node:zlib";

// CRC-32 (PNG chunks). zlib.crc32 needs Node 22.2+, so it is done here.
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Strict PNG check before pdf-lib sees the bytes: pdf-lib can spin forever on
 * a damaged PNG, which would hang the request. Checks the chunk layout and
 * CRCs, and that the image data inflates to exactly the size IHDR promises.
 */
const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const MAX_EDGE = 6000;

export function isSafePng(bytes: Uint8Array): boolean {
  try {
    if (bytes.length < 57 || SIGNATURE.some((value, i) => bytes[i] !== value)) return false;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let offset = 8;
    let width = 0;
    let height = 0;
    let bitDepth = 0;
    let colorType = -1;
    let interlace = 0;
    const idat: Uint8Array[] = [];
    let first = true;
    let ended = false;
    while (offset + 12 <= bytes.length) {
      const length = view.getUint32(offset);
      if (length > bytes.length - offset - 12) return false;
      const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
      const data = bytes.subarray(offset + 8, offset + 8 + length);
      const crc = view.getUint32(offset + 8 + length);
      if (crc32(bytes.subarray(offset + 4, offset + 8 + length)) >>> 0 !== crc) return false;
      if (first) {
        if (type !== "IHDR" || length !== 13) return false;
        width = view.getUint32(offset + 8);
        height = view.getUint32(offset + 12);
        bitDepth = data[8];
        colorType = data[9];
        interlace = data[12];
        first = false;
      } else if (type === "IDAT") {
        idat.push(data);
      } else if (type === "IEND") {
        ended = true;
        break;
      }
      offset += length + 12;
    }
    if (!ended || !idat.length || !(colorType in CHANNELS) || interlace !== 0) return false;
    if (width < 1 || height < 1 || width > MAX_EDGE || height > MAX_EDGE) return false;
    if (![1, 2, 4, 8, 16].includes(bitDepth)) return false;
    const rowBytes = Math.ceil((width * CHANNELS[colorType] * bitDepth) / 8);
    const expected = height * (rowBytes + 1);
    const total = idat.reduce((sum, part) => sum + part.length, 0);
    const joined = new Uint8Array(total);
    let at = 0;
    for (const part of idat) {
      joined.set(part, at);
      at += part.length;
    }
    const raw = inflateSync(joined, { maxOutputLength: expected + 1 });
    return raw.length === expected;
  } catch {
    return false;
  }
}

/** JPEG: starts with SOI and contains a frame header (SOF0/SOF1/SOF2). */
export function isSafeJpeg(bytes: Uint8Array): boolean {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) return false;
    const marker = bytes[offset + 1];
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) return true;
    const length = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (length < 2) return false;
    offset += 2 + length;
  }
  return false;
}

export function isSafeImage(bytes: Uint8Array, mime: string): boolean {
  return mime === "image/png" ? isSafePng(bytes) : mime === "image/jpeg" ? isSafeJpeg(bytes) : false;
}

/** PNG or JPEG by magic bytes, else null. */
export function sniffImage(bytes: Uint8Array): "image/png" | "image/jpeg" | null {
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
}
