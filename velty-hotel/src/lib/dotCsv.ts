/** DOT monthly report as CSV. Pure so it can be unit tested with node:test. */

export type DotReport = {
  month: string;
  rooms: number;
  room_nights_available: number;
  room_nights_sold: number;
  occupancy_rate: number;
  guest_arrivals: number;
  guest_nights: number;
  ota_block_nights: number;
  average_length_of_stay: number;
  nationalities: Array<{ nationality: string; arrivals: number | null; guest_nights: number | null }>;
};

function cell(value: unknown): string {
  const text = String(value ?? "");
  // Quote, and neutralise spreadsheet formulas in free-text cells.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n]/.test(safe) || safe !== text ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function dotReportCsv(
  report: DotReport,
  property: { name: string; dot_accreditation_no?: string | null; address?: string | null },
): string {
  const rows: unknown[][] = [
    ["Establishment", property.name],
    ["DOT accreditation no.", property.dot_accreditation_no ?? ""],
    ["Address", property.address ?? ""],
    ["Month", report.month],
    [],
    ["Rooms", report.rooms],
    ["Room nights available", report.room_nights_available],
    ["Room nights sold", report.room_nights_sold],
    ["Occupancy rate (%)", Number(report.occupancy_rate).toFixed(2)],
    ["Guest arrivals", report.guest_arrivals],
    ["Guest nights", report.guest_nights],
    ["Average length of stay (nights)", Number(report.average_length_of_stay).toFixed(2)],
    ["Room nights blocked by OTA calendars (no guest details)", report.ota_block_nights],
    [],
    ["Nationality", "Guest arrivals", "Guest nights"],
    ...report.nationalities.map((n) => [n.nationality, n.arrivals ?? 0, n.guest_nights ?? 0]),
  ];
  return rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
