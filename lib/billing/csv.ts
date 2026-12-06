import { CLAIM_LABEL, methodLabel, type BillListItem } from "./types";

/** Manila calendar days [from, to] as UTC ISO bounds for created_at. */
export function manilaBounds(from: string, to: string): { start: string; end: string } {
  const end = new Date(Date.parse(`${to}T00:00:00+08:00`) + 86_400_000);
  return { start: new Date(`${from}T00:00:00+08:00`).toISOString(), end: end.toISOString() };
}

export function manilaDate(iso: string): string {
  return new Date(Date.parse(iso) + 8 * 3_600_000).toISOString().slice(0, 10);
}

const esc = (v: string | number | null) => {
  const s = v === null ? "" : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) || safe !== s ? `"${safe.replace(/"/g, '""')}"` : safe;
};

const money = (n: number | string) => Number(n).toFixed(2);

/**
 * Billing log CSV. Includes patient names and Senior/PWD ID numbers because
 * the BIR Senior/PWD sales book and HMO claims need them: owners only, and
 * every download is written to the audit log.
 */
export function billsCsv(bills: BillListItem[], meta: { clinic: string; from: string; to: string }): string {
  const rows: (string | number | null)[][] = [
    ["Clinic", meta.clinic],
    ["From", meta.from],
    ["To", meta.to],
    [],
    [
      "Date",
      "OR number",
      "Patient",
      "Senior/PWD ID",
      "Gross (PHP)",
      "HMO",
      "LOA code",
      "HMO covers (PHP)",
      "VAT exempt (PHP)",
      "Senior/PWD discount (PHP)",
      "Patient due (PHP)",
      "Paid (PHP)",
      "Payment",
      "HMO claim",
      "Claim submitted",
      "Claim settled",
      "Voided",
      "Void reason",
    ],
    ...bills.map((b) => [
      manilaDate(b.created_at),
      b.or_number,
      b.patient_name,
      b.senior_pwd_id,
      money(b.gross_php),
      b.hmo_provider,
      b.hmo_loa_code,
      money(b.hmo_covered_php),
      money(b.vat_exempt_php),
      money(b.discount_php),
      money(b.patient_due_php),
      money(b.paid_php),
      methodLabel(b.payment_method),
      b.hmo_claim_status ? CLAIM_LABEL[b.hmo_claim_status] : null,
      b.hmo_submitted_on,
      b.hmo_settled_on,
      b.voided_at ? manilaDate(b.voided_at) : null,
      b.void_reason,
    ]),
  ];
  return rows.map((row) => row.map(esc).join(",")).join("\r\n") + "\r\n";
}
