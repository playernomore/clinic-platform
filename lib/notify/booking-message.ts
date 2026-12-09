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
  /** 012: patient's cancel/reschedule link, when one was issued. */
  manageUrl?: string | null;
  /** 019: SMS wording. Email stays in English. */
  language?: SmsLanguage;
};

export type SmsLanguage = "en" | "taglish";

function clip(value: string, max: number): string {
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 3).trimEnd()}...` : clean;
}

export type MessageKind = "confirmation" | "reminder";

export const SMS_MAX = 160;

/** Plain characters only, so one SMS holds 160 characters (Parañaque -> Paranaque). */
export function smsPlain(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/[^\x20-\x7E]/g, "");
}

const WORDS = {
  en: {
    booked: (when: string) => `you're booked ${when}.`,
    remind: (when: string) => `reminder, your visit is tomorrow ${when}.`,
    remindShort: (when: string) => `visit tomorrow ${when}.`,
    early: " Arrive 15 min early.",
    change: "Change/cancel:",
    call: (phone: string) => ` To change, call ${phone}.`,
  },
  taglish: {
    booked: (when: string) => `booked ka na sa ${when}.`,
    remind: (when: string) => `paalala, bukas na ang visit mo ${when}.`,
    remindShort: (when: string) => `visit mo bukas ${when}.`,
    early: " Pumunta 15 min bago ang oras.",
    change: "Palit/cancel:",
    call: (phone: string) => ` Para magpalit, tumawag sa ${phone}.`,
  },
} as const;

/**
 * One SMS credit (160 characters) where possible. With a cancel/reschedule
 * link, the link replaces the "call to change" line and the clinic name and
 * branch are shortened first.
 */
export function bookingSms(input: BookingMessageInput, kind: MessageKind = "confirmation"): string {
  const words = WORDS[input.language ?? "en"];
  const build = (nameMax: number, branchMax: number, withTail: boolean, compact: boolean) => {
    const where = input.branch && branchMax > 0 ? ` (${clip(input.branch, branchMax)})` : "";
    const when = `${input.dateLabel}, ${input.timeLabel}${where}`;
    const what = kind === "reminder" ? (compact ? words.remindShort(when) : words.remind(when)) : words.booked(when);
    const tail = kind === "reminder" || !withTail ? "" : words.early;
    const change = input.manageUrl
      ? ` ${words.change} ${input.manageUrl}`
      : input.clinicPhone
        ? words.call(clip(input.clinicPhone, 20))
        : "";
    return smsPlain(`${clip(input.clinicName, nameMax)}: ${what} Ref ${input.reference}.${tail}${change}`);
  };
  const attempts = [
    [40, 24, true, false],
    [40, 24, false, false],
    [28, 16, false, true],
    [18, 12, false, true],
    [18, 0, false, true],
  ] as const;
  for (const [nameMax, branchMax, withTail, compact] of attempts) {
    const text = build(nameMax, branchMax, withTail, compact);
    if (text.length <= SMS_MAX) return text;
  }
  return build(18, 0, false, true);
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

function changeLine(input: BookingMessageInput): string {
  if (input.manageUrl) {
    return `To cancel or reschedule, open ${input.manageUrl} (you'll need the last 4 digits of your mobile number)${input.clinicPhone ? ` or call ${input.clinicPhone}` : ""}.`;
  }
  return input.clinicPhone ? `To change or cancel, call ${input.clinicPhone}.` : "To change or cancel, please contact the clinic.";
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
    changeLine(input),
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
  const tel = input.clinicPhone
    ? `<a href="tel:${e(input.clinicPhone.replace(/[^\d+]/g, ""))}">${e(input.clinicPhone)}</a>`
    : null;
  const change = input.manageUrl
    ? `<a href="${e(input.manageUrl)}" style="display:inline-block;margin:4px 0 8px;padding:10px 16px;border-radius:8px;background:#111827;color:#fff;text-decoration:none;font-weight:600">Cancel or reschedule</a><br><span style="color:#6b7280">You'll need the last 4 digits of your mobile number.${tel ? ` Or call ${tel}.` : ""}</span>`
    : tel
      ? `To change or cancel, call ${tel}.`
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
