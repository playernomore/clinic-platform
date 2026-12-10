export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

export function error(message: string, status: number): Response {
  return json({ error: message }, status);
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && ISO_DATE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

export function intParam(value: unknown, min: number, max: number): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

/** Messages the RPCs raise that are safe to show a guest. */
export const PUBLIC_RPC_ERRORS: Record<string, string> = {
  sold_out: "Sorry, that room type was just booked for these dates. Please pick another.",
  invalid_dates: "Please choose valid dates (up to 30 nights, within the next year).",
  over_capacity: "Too many guests for this room type.",
  invalid_name: "Please enter the guest's full name.",
  invalid_guest_count: "The number of Senior Citizen / PWD guests can't exceed the total guests.",
  room_type_not_found: "That room type no longer exists.",
};

/** Image types accepted for deposit screenshots, sniffed from the first bytes. */
export function sniffImage(bytes: Uint8Array): { mime: string; ext: string } | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return { mime: "image/png", ext: "png" };
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return { mime: "image/webp", ext: "webp" };
  if (ascii(4, 8) === "ftyp" && /^(heic|heix|mif1|msf1)$/.test(ascii(8, 12))) return { mime: "image/heic", ext: "heic" };
  return null;
}
