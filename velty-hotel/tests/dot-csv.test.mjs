import assert from "node:assert/strict";
import { test } from "node:test";

import { dotReportCsv } from "../src/lib/dotCsv.ts";

test("DOT CSV: summary, nationality rows, quoting and formula guard", () => {
  const csv = dotReportCsv(
    {
      month: "2026-12", rooms: 5, room_nights_available: 155, room_nights_sold: 62, occupancy_rate: 40,
      guest_arrivals: 30, guest_nights: 90, ota_block_nights: 8, average_length_of_stay: 2.5,
      nationalities: [
        { nationality: "Philippines", arrivals: 24, guest_nights: 70 },
        { nationality: "Korea, Republic of", arrivals: 6, guest_nights: 20 },
        { nationality: "=HYPERLINK(1)", arrivals: null, guest_nights: 0 },
      ],
    },
    { name: "Casa Alon", dot_accreditation_no: "DOT-R1-123", address: "San Juan, La Union" },
  );
  const lines = csv.trimEnd().split("\r\n");
  assert.equal(lines[0], "Establishment,Casa Alon");
  assert.ok(lines.includes("Occupancy rate (%),40.00"));
  assert.ok(lines.includes("Philippines,24,70"));
  assert.ok(lines.includes('"Korea, Republic of",6,20'));
  assert.ok(lines.includes(`"'=HYPERLINK(1)",0,0`));
  assert.ok(lines.includes('Address,"San Juan, La Union"'));
});
