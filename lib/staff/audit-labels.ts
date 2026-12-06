/**
 * Human labels for audit_logs.action. Pure, used by the audit page and CSV.
 * Unknown actions fall back to the raw name.
 */
const LABELS: Record<string, string> = {
  "patient.created": "Patient created",
  "patient.chart_viewed": "Chart opened",
  "patient.exported": "Records exported (ZIP)",
  "public_booking.created": "Online booking",
  "public_booking.consent_given": "Privacy consent given (booking)",
  "medical_record.uploaded": "File uploaded",
  "medical_record.viewed": "File opened",
  "medical_record.written": "Clinical note written",
  "medical_record.printed": "Note printed (PDF)",
  "queue.status.waiting": "Checked in",
  "queue.status.in_consult": "Called in to consult",
  "queue.status.completed": "Consult completed",
  "queue.status.no_show": "Marked no-show",
  "queue.status.cancelled": "Visit cancelled",
  "queue.status.scheduled": "Visit restored",
  "drive.connected": "Google Drive connected",
  "drive.disconnected": "Google Drive disconnected",
  "drive.backup.run": "Drive backup ran",
  "audit.exported": "Audit log downloaded",
  "reports.viewed": "Reports opened",
  "reports.exported": "Reports downloaded (CSV)",
  "admin.sms_addon_changed": "SMS add-on changed (ClinicSuite)",
  "admin.reports_addon_changed": "Reports add-on changed (ClinicSuite)",
  "admin.billing_addon_changed": "Billing add-on changed (ClinicSuite)",
  "billing.recorded": "Visit billed",
  "billing.voided": "Bill voided",
  "billing.claims_updated": "HMO claims updated",
  "billing.vat_setting_changed": "VAT-registered setting changed",
  "billing.viewed": "Billing log opened",
  "billing.exported": "Billing log downloaded (CSV)",
  "clinic.site_updated": "Website updated",
  "member.invited": "Staff invited",
  "member.role_changed": "Staff role changed",
  "member.deactivated": "Staff deactivated",
  "member.reactivated": "Staff reactivated",
  "admin.clinic_created": "Clinic created (ClinicSuite)",
  "admin.package_changed": "Package changed (ClinicSuite)",
  "admin.details_changed": "Clinic details changed (ClinicSuite)",
  "admin.clinic_suspended": "Clinic suspended (ClinicSuite)",
  "admin.clinic_reactivated": "Clinic reactivated (ClinicSuite)",
  "admin.member_invited": "Staff invited (ClinicSuite)",
  "admin.member_deactivated": "Staff deactivated (ClinicSuite)",
  "admin.member_reactivated": "Staff reactivated (ClinicSuite)",
};

export function auditLabel(action: string): string {
  return LABELS[action] ?? action;
}

/** Filter groups shown on the audit page. */
export const AUDIT_FILTERS: { value: string; label: string; prefix: string }[] = [
  { value: "records", label: "Records & notes", prefix: "medical_record." },
  { value: "patients", label: "Patients & exports", prefix: "patient." },
  { value: "queue", label: "Queue", prefix: "queue." },
  { value: "booking", label: "Online booking", prefix: "public_booking." },
  { value: "drive", label: "Google Drive", prefix: "drive." },
  { value: "staff", label: "Staff", prefix: "member." },
  { value: "account", label: "Package & account", prefix: "admin." },
];

export function auditFilterPrefix(value: string | undefined): string | null {
  return AUDIT_FILTERS.find((item) => item.value === value)?.prefix ?? null;
}

function csvCell(value: unknown): string {
  let text = value == null ? "" : typeof value === "string" ? value : JSON.stringify(value);
  // Stop spreadsheet formula injection.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(rows: unknown[][]): string {
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
