/**
 * Confirmation text for a booking. Deliberately short and free of medical
 * details or the patient's name, since an SMS can be read by anyone holding
 * the phone. Pure functions, shared by the sender and the demo preview.
 */

export type BookingMessageInput = {
  clinicName: string;
  reference: string;
  /** "Mon, Dec 8" */
  dateLabel: string;
  /** "9:30 AM" */
  timeLabel: string;
  branch: string | null;
  doctor: string | null;
  clinicPhone: string | null;
};

function clip(value: string, max: number): string {
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 3).trimEnd()}...` : clean;
}

export type MessageKind = "confirmation" | "reminder";

/** About 160 characters for typical clinic names (one SMS credit). */
export function bookingSms(input: BookingMessageInput, kind: MessageKind = "confirmation"): string {
  const where = input.branch ? ` (${clip(input.branch, 24)})` : "";
  const call = input.clinicPhone ? ` To change, call ${clip(input.clinicPhone, 20)}.` : "";
  const what =
    kind === "reminder"
      ? `reminder, your visit is tomorrow ${input.dateLabel}, ${input.timeLabel}${where}.`
      : `you're booked ${input.dateLabel}, ${input.timeLabel}${where}.`;
  const tail = kind === "reminder" ? "" : " Arrive 15 min early.";
  return `${clip(input.clinicName, 40)}: ${what} Ref ${input.reference}.${tail}${call}`;
}

export function bookingEmailSubject(input: BookingMessageInput, kind: MessageKind = "confirmation"): string {
  const lead = kind === "reminder" ? "Reminder: your visit tomorrow" : "Booking confirmed";
  return `${lead}: ${clip(input.clinicName, 60)}, ${input.dateLabel} ${input.timeLabel} (${input.reference})`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function rows(input: BookingMessageInput): [string, string][] {
  return [
    ["Reference", input.reference],
    ["Date", input.dateLabel],
    ["Time", input.timeLabel],
    ...(input.branch ? ([["Branch", input.branch]] as [string, string][]) : []),
    ["Doctor", input.doctor ?? "Any available doctor"],
  ];
}

const ARRIVAL_NOTE =
  "Please arrive 15 minutes early and show your reference at the front desk. Bring a valid ID, your HMO card, and your Senior/PWD ID if you have one.";

export function bookingEmailText(input: BookingMessageInput, kind: MessageKind = "confirmation"): string {
  return [
    kind === "reminder"
      ? `This is a reminder of your appointment at ${input.clinicName} tomorrow.`
      : `Your appointment at ${input.clinicName} is confirmed.`,
    "",
    ...rows(input).map(([label, value]) => `${label}: ${value}`),
    "",
    ARRIVAL_NOTE,
    input.clinicPhone ? `To change or cancel, call ${input.clinicPhone}.` : "To change or cancel, please contact the clinic.",
    "",
    "You received this because this email was entered when booking, for a confirmation and a reminder the day before. Your details are protected under the Data Privacy Act of 2012 (RA 10173).",
  ].join("\n");
}

export function bookingEmailHtml(input: BookingMessageInput, kind: MessageKind = "confirmation"): string {
  const e = escapeHtml;
  const table = rows(input)
    .map(
      ([label, value]) =>
        `<tr><td style="padding:6px 12px 6px 0;color:#6b7280">${e(label)}</td><td style="padding:6px 0;font-weight:600">${e(value)}</td></tr>`,
    )
    .join("");
  const change = input.clinicPhone
    ? `To change or cancel, call <a href="tel:${e(input.clinicPhone.replace(/[^\d+]/g, ""))}">${e(input.clinicPhone)}</a>.`
    : "To change or cancel, please contact the clinic.";
  return `<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#111827">
<div style="max-width:520px;margin:24px auto;background:#fff;border-radius:12px;padding:28px">
<h1 style="margin:0 0 4px;font-size:22px">${kind === "reminder" ? "See you tomorrow!" : "You're booked!"}</h1>
<p style="margin:0 0 20px;color:#6b7280">${e(input.clinicName)}</p>
<table style="border-collapse:collapse;font-size:15px">${table}</table>
<p style="margin:20px 0 0;font-size:14px;line-height:1.5">${e(ARRIVAL_NOTE)}</p>
<p style="margin:12px 0 0;font-size:14px">${change}</p>
<p style="margin:24px 0 0;font-size:12px;color:#9ca3af">You received this because this email was entered when booking, for a confirmation and a reminder the day before. Your details are protected under the Data Privacy Act of 2012 (RA 10173).</p>
</div></body></html>`;
}
