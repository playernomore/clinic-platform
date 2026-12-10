import assert from "node:assert/strict";
import { test } from "node:test";

import { parseIcalEvents } from "../server/ical-parse.ts";

const feed = [
  "BEGIN:VCALENDAR",
  "PRODID:-//Airbnb Inc//Hosting Calendar 1.0//EN",
  "BEGIN:VEVENT",
  "DTEND;VALUE=DATE:20261227",
  "DTSTART;VALUE=DATE:20261224",
  "UID:1418fb94e984-abc@airbnb.com",
  "SUMMARY:Reserved",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART:20261230T060000Z",
  "DTEND:20261231T040000Z",
  "UID:agoda-",
  " 778899",
  "SUMMARY:CLOSED - Not available",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;VALUE=DATE:20270105",
  "UID:single-day",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

test("iCal import: all-day, UTC date-time (to Manila) and folded lines", () => {
  const events = parseIcalEvents(feed);
  assert.deepEqual(events[0], { uid: "1418fb94e984-abc@airbnb.com", start: "2026-12-24", end: "2026-12-27", summary: "Reserved" });
  assert.equal(events[1].uid, "agoda-778899");
  assert.equal(events[1].start, "2026-12-30"); // 06:00Z = 14:00 Manila
  assert.equal(events[1].end, "2026-12-31"); // 04:00Z = 12:00 Manila
});

test("iCal import: missing DTEND means a one-night block", () => {
  const events = parseIcalEvents(feed);
  assert.deepEqual(events[2], { uid: "single-day", start: "2027-01-05", end: "2027-01-06", summary: "" });
});
