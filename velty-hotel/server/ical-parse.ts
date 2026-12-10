/**
 * Minimal RFC 5545 reader for OTA availability feeds (Airbnb, Agoda,
 * Booking.com): VEVENTs with UID, DTSTART, DTEND and SUMMARY. Dates come back
 * as YYYY-MM-DD with an exclusive end, matching bookings.check_out_date.
 */

export type ParsedEvent = { uid: string; start: string; end: string; summary: string };

function unfold(text: string): string[] {
  return text.replace(/\r\n|\r/g, "\n").replace(/\n[ \t]/g, "").split("\n");
}

function unescape(value: string): string {
  return value.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim();
}

function addDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** DATE (20261224) or DATE-TIME (20261224T140000[Z]) to a Manila calendar date. */
export function icalDate(value: string, params: string): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  if (!h || !z) {
    // All-day, or floating / TZID local time: take the calendar date as written.
    void params;
    return `${y}-${mo}-${d}`;
  }
  const utc = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
  return new Date(utc + 8 * 3_600_000).toISOString().slice(0, 10); // Asia/Manila, no DST
}

export function parseIcalEvents(text: string): ParsedEvent[] {
  const events: ParsedEvent[] = [];
  let current: Partial<ParsedEvent> | null = null;
  let index = 0;
  for (const line of unfold(text)) {
    if (line === "BEGIN:VEVENT") {
      current = {};
      continue;
    }
    if (line === "END:VEVENT") {
      if (current?.start) {
        const start = current.start;
        const end = current.end && current.end > start ? current.end : addDay(start);
        events.push({ uid: current.uid ?? `${start}-${index}`, start, end, summary: current.summary ?? "" });
      }
      current = null;
      index++;
      continue;
    }
    if (!current) continue;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const [name, ...paramParts] = line.slice(0, colon).split(";");
    const params = paramParts.join(";");
    const value = line.slice(colon + 1);
    switch (name.toUpperCase()) {
      case "UID":
        current.uid = value.trim().slice(0, 255);
        break;
      case "DTSTART":
        current.start = icalDate(value, params) ?? undefined;
        break;
      case "DTEND":
        current.end = icalDate(value, params) ?? undefined;
        break;
      case "SUMMARY":
        current.summary = unescape(value).slice(0, 120);
        break;
    }
  }
  return events;
}
