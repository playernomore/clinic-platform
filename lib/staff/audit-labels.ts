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
  "medical_record.printed": "Document printed (PDF)",
  "medical_record.portal_downloaded": "Document downloaded by patient (portal)",
  "patient.portal_link_issued": "Patient portal link created",
  "patient.portal_link_revoked": "Patient portal link turned off",
  "patient.portal_viewed": "Patient opened their portal",
  "appointment.teleconsult_updated": "Teleconsult / document hold changed",
  "appointment.marked_paid": "Visit marked paid",
  "appointment.marked_unpaid": "Visit marked unpaid",
  "appointment.payment_proof_uploaded": "Proof of payment uploaded (portal)",
  "appointment.payment_proof_viewed": "Proof of payment opened",
  "dispensary.stock_received": "Medicine stock received",
  "dispensary.box_opened": "Medicine box opened",
  "dispensary.stock_adjusted": "Medicine stock adjusted",
  "dispensary.sale_recorded": "Dispensary sale",
  "dispensary.slip_printed": "Charge slip printed",
  "member.credentials_updated": "Doctor credentials updated",
  "member.signature_updated": "Doctor e-signature updated",
  "clinic.rx_details_updated": "Letterhead updated",
  "clinic.rx_logo_updated": "Letterhead logo updated",
  "clinic.upgrade_requested": "Add-on requested",
  "admin.upgrade_applied": "Add-on or service applied (VELTY Solutions)",
  "admin.addon_removed": "Add-on stopped (VELTY Solutions)",
  "video.presence_online": "Doctor went online (video)",
  "video.presence_busy": "Doctor busy in a video call",
  "video.presence_offline": "Doctor went offline (video)",
  "video.consent_given": "Telemedicine consent given",
  "video.paid": "Video consultation paid (PayMongo)",
  "video.not_accepted": "Video patient not seen in time (refund due)",
  "video.declined": "Video consultation declined by doctor",
  "video.refunded": "Video consultation refunded",
  "video.call_started": "Video call started",
  "video.call_ended": "Video call ended",
  "video.link_created": "Video link created for a booked teleconsult",
  "video.settings_updated": "Video consultation settings changed",
  "video.paymongo_connected": "PayMongo connected for video consultations",
  "video.paymongo_disconnected": "PayMongo disconnected",
  "queue.status.waiting": "Checked in",
  "queue.status.in_consult": "Called in to consult",
  "queue.status.completed": "Consult completed",
  "queue.status.no_show": "Marked no-show",
  "queue.status.cancelled": "Visit cancelled",
  "queue.status.scheduled": "Visit restored",
  "queue.self_check_in": "Patient checked in (lobby QR)",
  "queue.self_walk_in": "Walk-in joined the queue (lobby QR)",
  "drive.connected": "Google Drive connected",
  "drive.disconnected": "Google Drive disconnected",
  "drive.backup.run": "Drive backup ran",
  "audit.exported": "Audit log downloaded",
  "reports.viewed": "Reports opened",
  "reports.exported": "Reports downloaded (CSV)",
  "admin.sms_addon_changed": "SMS add-on changed (VELTY Care)",
  "admin.sms_credits_adjusted": "SMS credits adjusted (VELTY Care)",
  "admin.patients_imported": "Patients imported from CSV (VELTY Care)",
  "admin.medicines_imported": "Medicine stock imported from CSV (VELTY Care)",
  "privacy.contact_updated": "Data Protection Officer updated",
  "privacy.kit_printed": "Privacy Notice / DPA printed",
  "admin.reports_addon_changed": "Reports add-on changed (VELTY Care)",
  "admin.billing_addon_changed": "Billing add-on changed (VELTY Care)",
  "billing.recorded": "Visit billed",
  "billing.voided": "Bill voided",
  "billing.claims_updated": "HMO claims updated",
  "billing.vat_setting_changed": "VAT-registered setting changed",
  "billing.viewed": "Billing log opened",
  "billing.exported": "Billing log downloaded (CSV)",
  "clinic.site_updated": "Website updated",
  "chat.file_shared": "File shared in staff chat",
  "chat.file_opened": "Chat file opened",
  "chat.file_downloaded": "Chat file downloaded",
  "chat.file_deleted": "Chat file deleted",
  "chat.file_saved_to_chart": "Chat file saved to patient chart",
  "member.invited": "Staff invited",
  "member.role_changed": "Staff role changed",
  "member.deactivated": "Staff deactivated",
  "member.reactivated": "Staff reactivated",
  "admin.clinic_created": "Clinic created (VELTY Care)",
  "admin.package_changed": "Package changed (VELTY Care)",
  "admin.details_changed": "Clinic details changed (VELTY Care)",
  "admin.site_updated": "Website updated (VELTY Care staff)",
  "admin.clinic_suspended": "Clinic suspended (VELTY Care)",
  "admin.clinic_reactivated": "Clinic reactivated (VELTY Care)",
  "trial.signup": "Free trial started",
  "admin.trial_converted": "Free trial converted to paid (VELTY Care)",
  "admin.trial_extended": "Free trial extended (VELTY Care)",
  "admin.member_invited": "Staff invited (VELTY Care)",
  "admin.member_deactivated": "Staff deactivated (VELTY Care)",
  "admin.member_reactivated": "Staff reactivated (VELTY Care)",
  "subscription.proof_submitted": "Proof of payment sent to VELTY",
  "addons.order_submitted": "Add-ons paid, sent to VELTY to check",
  "member.profile_updated": "Staff profile updated",
  "member.photo_updated": "Staff photo updated",
  "subscription.paid": "Subscription payment received",
  "patient.deleted": "Patient deleted",
  "appointment.deleted": "Appointment deleted",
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
  { value: "visits", label: "Teleconsult & payment", prefix: "appointment." },
  { value: "dispensary", label: "Dispensary", prefix: "dispensary." },
  { value: "drive", label: "Google Drive", prefix: "drive." },
  { value: "staff", label: "Staff", prefix: "member." },
  { value: "chat", label: "Staff chat files", prefix: "chat." },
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
