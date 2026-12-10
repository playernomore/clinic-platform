import assert from "node:assert/strict";
import { test } from "node:test";

import { buildBlockedCalendar } from "../server/ical.ts";

test("iCal feed: all-day blocked ranges with exclusive DTEND and CRLF lines", () => {
  const ics = buildBlockedCalendar({
    calendarName: "Casa Alon, Deluxe; Sea View",
    uidPrefix: "rt1",
    ranges: [{ start_date: "2026-12-24", end_date: "2026-12-27" }],
    now: new Date("2026-12-10T00:00:00Z"),
  });
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n"));
  assert.ok(ics.includes("DTSTART;VALUE=DATE:20261224\r\n"));
  assert.ok(ics.includes("DTEND;VALUE=DATE:20261227\r\n"));
  assert.ok(ics.includes("X-WR-CALNAME:Casa Alon\\, Deluxe\; Sea View\r\n"));
  assert.ok(ics.includes("DTSTAMP:20261210T000000Z\r\n"));
  assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
});

test("iCal feed: long lines are folded at 75 octets", () => {
  const ics = buildBlockedCalendar({ calendarName: "x".repeat(200), uidPrefix: "rt", ranges: [] });
  for (const line of ics.split("\r\n")) assert.ok(new TextEncoder().encode(line).length <= 75, line);
});
