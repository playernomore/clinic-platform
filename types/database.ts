// Hand-written to match supabase/migrations/001_init.sql, 002_public_booking.sql
// 003_queue_and_records.sql, 004_consult_audit_drive.sql, 005_admin_settings.sql (and later, incl. 011_sales_leads.sql).
// Regenerate with `supabase gen types typescript --local > types/database.ts`
// once a Supabase project is linked.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type PlanTier = "A" | "B" | "C";
export type MemberRole = "owner" | "doctor" | "secretary";
/** 021: "trial" = 14-day free trial; it has ended once trial_ends_at has passed (lib/trial.ts). */
export type ClinicStatus = "active" | "suspended" | "trial";
export type VisitType = "online_booking" | "walk_in";
export type AppointmentStatus =
  | "scheduled"
  | "waiting"
  | "in_consult"
  | "completed"
  | "cancelled"
  | "no_show";
export type RecordType = "soap_note" | "lab_result" | "imaging" | "prescription" | "medical_cert" | "lab_request";

export type LeadStatus = "new" | "contacted" | "demo_scheduled" | "demo_done" | "won" | "lost";
export type LeadSource = "website" | "manual" | "trial";

export type SalesLeadRow = {
  id: string;
  created_at: string;
  updated_at: string;
  name: string;
  clinic_name: string;
  specialty: string | null;
  city: string | null;
  mobile: string | null;
  email: string | null;
  doctors: number | null;
  branches: number | null;
  message: string | null;
  interested_tier: PlanTier | null;
  source: LeadSource;
  status: LeadStatus;
  lost_reason: string | null;
  next_follow_up_on: string | null;
  converted_clinic_id: string | null;
};

export type SalesLeadNoteRow = {
  id: string;
  lead_id: string;
  author_id: string | null;
  kind: "note" | "status" | "converted";
  body: string;
  created_at: string;
};

/** 025: customer support tickets from VELTYCare and VELTYStudio (Control Panel inbox). */
export type SupportProduct = "care" | "studio" | "erp";
export type SupportStatus = "open" | "waiting" | "closed";
export type SupportCategory = "question" | "problem" | "billing" | "feature" | "other";

export type SupportTicketRow = {
  id: string;
  number: number;
  product: SupportProduct;
  tenant_id: string;
  tenant_name: string;
  requester_user_id: string | null;
  requester_name: string | null;
  requester_email: string;
  requester_role: string | null;
  subject: string;
  category: SupportCategory;
  status: SupportStatus;
  created_at: string;
  updated_at: string;
  last_message_at: string;
  closed_at: string | null;
};

export type SupportMessageRow = {
  id: string;
  ticket_id: string;
  author: "customer" | "staff";
  author_name: string | null;
  author_email: string | null;
  body: string;
  created_at: string;
};

export type AppPriceRow = {
  product: "care" | "studio" | "erp";
  tier: string;
  monthly_php: number;
  annual_monthly_php: number;
  updated_at: string;
  updated_by: string | null;
};

export type AppAddonPriceRow = {
  product: "care" | "studio" | "erp" | "all";
  code: string;
  name: string;
  note: string | null;
  billing: "monthly" | "prepaid" | "one_time";
  price_php: number;
  price_max_php: number | null;
  sort_order: number;
  updated_at: string;
  updated_by: string | null;
};

export type AppPriceChangeRow = {
  id: number;
  product: string;
  tier: string;
  old_monthly_php: number | null;
  new_monthly_php: number;
  old_annual_monthly_php: number | null;
  new_annual_monthly_php: number;
  changed_by: string | null;
  changed_at: string;
};

type Table<Row, Required extends keyof Row> = {
  Row: Row;
  Insert: Partial<Row> & Pick<Row, Required>;
  Update: Partial<Row>;
  Relationships: [];
};

export type ClinicRow = {
  id: string;
  slug: string;
  custom_domain: string | null;
  name: string;
  plan_tier: PlanTier;
  max_doctors: number;
  max_staff: number;
  storage_quota_bytes: number;
  storage_used_bytes: number;
  drive_sync_enabled: boolean;
  /** Deprecated by 019 (prepaid SMS credits). Kept for history; never read. */
  sms_addon_enabled: boolean;
  /** 008: paid Reports add-on for Package A/B (Package C always has reports). */
  reports_addon_enabled: boolean;
  billing_addon_enabled: boolean;
  billing_vat_registered: boolean;
  /** 014: add-on flags, prepaid SMS credits, branch limit, Rx branding. */
  has_dispensary: boolean;
  has_custom_templates: boolean;
  has_audit_logs: boolean;
  /** 027: Staff Chat add-on (Package A); B and C have chat included. */
  has_staff_chat: boolean;
  /** 035: Online Video Consultation add-on (Package A); B and C have it included. */
  has_video_consult: boolean;
  sms_credits_balance: number;
  max_branches: number;
  rx_logo_path: string | null;
  clinic_address: string | null;
  clinic_phone: string | null;
  theme_config: Json;
  /** 005 */
  status: ClinicStatus;
  /** 021: end of the free trial; null for paid clinics. */
  trial_ends_at: string | null;
  /** 024: end of the paid period; null = never paid online or recorded (no lapse). */
  paid_until: string | null;
  billing_cycle: BillingCycle | null;
  created_at: string;
};

/** 027: staff chat. */
export type ChatRoomKind = "general" | "direct";

export type ChatRoomRow = {
  id: string;
  clinic_id: string;
  kind: ChatRoomKind;
  user_a: string | null;
  user_b: string | null;
  last_message_at: string | null;
  created_at: string;
};

export type ChatMessageRow = {
  id: string;
  clinic_id: string;
  room_id: string;
  sender_id: string | null;
  body: string;
  patient_id: string | null;
  file_path: string | null;
  file_name: string | null;
  file_size_bytes: number | null;
  file_mime: string | null;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
};

export type ChatReadRow = { room_id: string; user_id: string; last_read_at: string };

/** 024 */
export type BillingCycle = "monthly" | "annual";

/** 024: one checkout or manual payment of the VELTYCare subscription. */
export type SubscriptionPaymentRow = {
  id: string;
  clinic_id: string;
  /** 030: "proof" = the owner uploaded a GCash/bank proof for VELTY to review. */
  provider: "paymongo" | "manual" | "proof";
  status: "pending" | "paid" | "failed" | "cancelled";
  plan_tier: PlanTier;
  cycle: BillingCycle;
  amount_php: number;
  line_items: Json;
  checkout_session_id: string | null;
  checkout_url: string | null;
  provider_payment_id: string | null;
  method: string | null;
  reference: string | null;
  note: string | null;
  failure_reason: string | null;
  receipt_number: string | null;
  period_start: string | null;
  period_end: string | null;
  paid_at: string | null;
  bill_to_email: string | null;
  receipt_emailed_at: string | null;
  recorded_by: string | null;
  /** 030: proof image in the private subscription-proofs bucket. */
  proof_path?: string | null;
  submitted_by?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  /** 031: the id of the copy sent to VELTY Admin, if any. */
  core_request_id?: string | null;
  created_at: string;
};

export type BillingEmailKind =
  | "welcome"
  | "trial_ending"
  | "trial_ended"
  | "renewal_due"
  | "payment_overdue"
  | "payment_failed"
  | "suspended"
  | "receipt";

export type BillingEmailLogRow = {
  id: string;
  clinic_id: string;
  kind: BillingEmailKind;
  period_key: string;
  status: "sent" | "failed" | "skipped";
  error_code: string | null;
  sent_at: string;
};

export type ClinicMemberRow = {
  id: string;
  clinic_id: string;
  user_id: string;
  role: MemberRole;
  is_active: boolean;
  /** 015: the doctor's name as printed on documents. */
  display_name?: string | null;
  /** 014: doctor credentials for Rx, lab requests and medical certificates. */
  prc_number?: string | null;
  ptr_number?: string | null;
  s2_number?: string | null;
  specialty?: string | null;
  signature_path?: string | null;
  /** 033: staff photo in clinic-branding, shown to the whole clinic. */
  photo_path?: string | null;
};

/** 033: contact details only the owner and the person themself can read. */
export type ClinicMemberPrivateRow = {
  member_id: string;
  clinic_id: string;
  contact_email: string | null;
  mobile: string | null;
  home_address: string | null;
  birthday: string | null;
  consent_at: string | null;
  consent_by: string | null;
  updated_at: string;
};

/** 032: an owner's cart of add-ons, paid with one proof. Its lines are a sales_invoice. */
export type AddonOrderStatus = "pending" | "paid" | "rejected" | "cancelled";
export type AddonOrderRow = {
  id: string;
  clinic_id: string;
  invoice_id: string;
  status: AddonOrderStatus;
  amount_php: number;
  method: string;
  reference: string;
  paid_on: string;
  note: string | null;
  /** null for a card (PayMongo) order, 034 */
  proof_path: string | null;
  submitted_by: string | null;
  core_request_id: string | null;
  checkout_session_id: string | null;
  checkout_url: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  rejection_reason: string | null;
  created_at: string;
};

export type PatientRow = {
  id: string;
  clinic_id: string;
  full_name: string;
  birth_date: string | null;
  sex: string | null;
  mobile_number: string | null;
  senior_pwd_id: string | null;
  notes: string | null;
  created_at: string;
};

export type AppointmentRow = {
  id: string;
  clinic_id: string;
  patient_id: string;
  doctor_id: string | null;
  scheduled_at: string;
  visit_type: VisitType;
  queue_number: number | null;
  status: AppointmentStatus;
  hmo_provider: string | null;
  fee_php: number | null;
  /** 002: public booking fields (display names from theme_config). */
  branch_name: string | null;
  requested_doctor: string | null;
  booking_ref: string | null;
  /** 003: live queue. queue_number is unique per clinic, branch and queue_date. */
  queue_date: string | null;
  checked_in_at: string | null;
  consult_started_at: string | null;
  completed_at: string | null;
  /** 006: latest booking confirmation result (SMS with the add-on, else email). */
  confirmation_status: ConfirmationStatus | null;
  /** 007: email typed at booking (with consent), for the day-before reminder. */
  reminder_email: string | null;
  reminder_sent_at: string | null;
  /** 012: set when the patient cancels or moves the visit from their link. */
  patient_cancelled_at?: string | null;
  patient_cancel_reason?: string | null;
  patient_rescheduled_at?: string | null;
  patient_reschedule_count?: number;
  /** 014: teleconsult and pay-to-unlock documents. */
  consult_type?: ConsultType;
  meeting_url?: string | null;
  is_paid?: boolean;
  release_docs_on_payment?: boolean;
  payment_proof_path?: string | null;
  /** 017: checked in from the lobby QR (or joined as a self walk-in). */
  self_checked_in?: boolean;
  created_at: string;
};

export type ConsultType = "in_person" | "teleconsult";

export type ConfirmationStatus = "sent" | "failed" | "skipped";

/** 007: a visit due for its day-before reminder. */
export type DueReminderRow = {
  appointment_id: string;
  clinic_id: string;
  clinic_name: string;
  theme_config: Json;
  /** 019: true while the clinic has SMS credits (column name kept for compatibility). */
  sms_addon_enabled: boolean;
  booking_ref: string;
  scheduled_at: string;
  branch_name: string | null;
  requested_doctor: string | null;
  mobile_number: string | null;
  reminder_email: string | null;
};

/** 006: one row per confirmation send attempt. No phone, email or message text. */
export type BookingNotificationRow = {
  id: string;
  clinic_id: string;
  appointment_id: string;
  /** 007 */
  kind: "confirmation" | "reminder";
  channel: "sms" | "email";
  status: ConfirmationStatus;
  provider: string;
  provider_message_id: string | null;
  error_code: string | null;
  created_at: string;
};

export type MedicalRecordRow = {
  id: string;
  clinic_id: string;
  patient_id: string;
  appointment_id: string | null;
  record_type: RecordType;
  title: string;
  clinical_notes: string | null;
  storage_path: string | null;
  file_size_bytes: number | null;
  mime_type: string | null;
  uploaded_by: string | null;
  /** 014: medical certificate verification code (QR). */
  cert_code?: string | null;
  /** 015: rest days on a medical certificate. */
  cert_rest_days?: number | null;
  created_at: string;
};

export type AuditLogRow = {
  id: string;
  clinic_id: string;
  actor_id: string | null;
  action: string;
  target_table: string;
  target_id: string | null;
  /** 004 */
  details: Json;
  created_at: string;
};

/** 004: service role only. */
export type DriveConnectionRow = {
  clinic_id: string;
  google_email: string | null;
  refresh_token_enc: string;
  root_folder_id: string;
  connected_by: string | null;
  connected_at: string;
  last_run_at: string | null;
  last_run_status: "ok" | "partial" | "failed" | null;
  last_error: string | null;
};

export type DriveFolderRow = { clinic_id: string; patient_id: string; folder_id: string };

export type DriveBackupItemRow = {
  record_id: string;
  clinic_id: string;
  status: "done" | "failed";
  drive_file_id: string | null;
  attempts: number;
  last_error: string | null;
  synced_at: string;
};

export type PublicClinic = Pick<
  ClinicRow,
  | "id"
  | "slug"
  | "custom_domain"
  | "name"
  | "plan_tier"
  | "max_doctors"
  | "max_staff"
  | "storage_quota_bytes"
  | "drive_sync_enabled"
  | "theme_config"
  | "status"
  | "trial_ends_at"
>;

/** 005: get_clinic_members() row. */
export type ClinicMemberWithEmail = {
  id: string;
  user_id: string;
  email: string;
  role: MemberRole;
  is_active: boolean;
  invite_pending: boolean;
};

export type PaymentMethod = "cash" | "ewallet" | "card" | "hmo" | "mixed" | "unpaid";
export type HmoClaimStatus = "pending" | "submitted" | "paid" | "denied";

export type VisitBillRow = {
  id: string;
  clinic_id: string;
  appointment_id: string;
  patient_id: string;
  gross_php: number;
  hmo_provider: string | null;
  hmo_loa_code: string | null;
  hmo_covered_php: number;
  senior_pwd_id: string | null;
  vat_exempt_php: number;
  discount_php: number;
  patient_due_php: number;
  paid_php: number;
  payment_method: PaymentMethod;
  or_number: string | null;
  hmo_claim_status: HmoClaimStatus | null;
  hmo_submitted_on: string | null;
  hmo_settled_on: string | null;
  voided_at: string | null;
  void_reason: string | null;
  voided_by: string | null;
  created_by: string | null;
  created_at: string;
};

// 014: add-ons, Done-For-You services, invoices.
export type UpgradeBillingTypeDb = "recurring" | "prepaid" | "one_time";

export type UpgradeCatalogRow = {
  code: string;
  name: string;
  billing_type: UpgradeBillingTypeDb;
  price_php: number;
  is_active: boolean;
  sort_order: number;
};

export type ClinicAddonRow = {
  clinic_id: string;
  code: string;
  quantity: number;
  monthly_price_php: number;
  started_at: string;
  updated_at: string;
};

export type ClinicUpgradeRow = {
  id: string;
  clinic_id: string;
  code: string;
  action: "applied" | "removed";
  quantity: number;
  billing_type: UpgradeBillingTypeDb;
  amount_php: number;
  invoice_item_id: string | null;
  details: Json;
  applied_by: string | null;
  applied_at: string;
};

export type UpgradeRequestStatus = "open" | "applied" | "declined";

export type ClinicUpgradeRequestRow = {
  id: string;
  clinic_id: string;
  code: string;
  quantity: number;
  note: string | null;
  status: UpgradeRequestStatus;
  requested_by: string | null;
  created_at: string;
  resolved_at: string | null;
};

export type SalesInvoiceKind = "quote" | "invoice";
export type SalesInvoiceStatus = "draft" | "sent" | "paid" | "void";

export type SalesInvoiceRow = {
  id: string;
  invoice_no: string;
  kind: SalesInvoiceKind;
  status: SalesInvoiceStatus;
  clinic_id: string | null;
  lead_id: string | null;
  bill_to_name: string;
  notes: string | null;
  payment_reference: string | null;
  created_by: string | null;
  created_at: string;
  paid_at: string | null;
  voided_at: string | null;
};

export type InvoiceLineBillingType = "subscription" | UpgradeBillingTypeDb;

export type SalesInvoiceItemRow = {
  id: string;
  invoice_id: string;
  code: string | null;
  description: string;
  billing_type: InvoiceLineBillingType;
  quantity: number;
  unit_price_php: number;
  amount_php: number;
  apply_on_payment: boolean;
  sort_order: number;
};

/** 019 adds refund and starting_balance. */
export type SmsCreditReason = "top_up" | "reminder" | "confirmation" | "adjustment" | "refund" | "starting_balance";

export type SmsCreditLedgerRow = {
  id: string;
  clinic_id: string;
  delta: number;
  balance_after: number;
  reason: SmsCreditReason;
  appointment_id: string | null;
  upgrade_id: string | null;
  /** 019: why an adjustment was made; for a refund, the reason it reverses. */
  note: string | null;
  created_at: string;
};

export type DispensaryBatchRow = {
  id: string;
  clinic_id: string;
  medicine_name: string;
  generic_name: string | null;
  lot_number: string | null;
  expiry_date: string | null;
  boxes_in_stock: number;
  tablets_per_box: number;
  loose_tablets: number;
  price_per_tablet: number;
  is_vat_exempt_eligible: boolean;
  created_at: string;
};

export type DispensaryDiscountType = "none" | "senior_citizen" | "pwd";

export type DispensarySaleRow = {
  id: string;
  clinic_id: string;
  patient_id: string | null;
  consultation_id: string | null;
  items: Json;
  subtotal: number;
  discount_type: DispensaryDiscountType;
  /** 018: Senior Citizen / PWD ID number, and the clinic's running sale number. */
  discount_id?: string | null;
  sale_number?: number | null;
  vat_exempt_amount: number;
  discount_amount: number;
  total_payable: number;
  created_by: string | null;
  created_at: string;
};

export type PlatformAdminRow = { user_id: string; created_at: string };

/** 035: online video consultation. */
export type PresenceStatus = "online" | "busy" | "offline";
export type VideoConsultStatus =
  | "pending_payment"
  | "waiting"
  | "in_call"
  | "completed"
  | "expired"
  | "cancelled"
  | "refund_due"
  | "refunded";

export type ClinicVideoSettingsRow = {
  clinic_id: string;
  enabled: boolean;
  fee_php: number;
  accept_minutes: number;
  /** Sealed with CLINIC_SECRET_KEY (lib/security/secret-box.ts). Service role only. */
  paymongo_secret_enc: string | null;
  paymongo_key_hint: string | null;
  paymongo_live: boolean | null;
  paymongo_webhook_id: string | null;
  paymongo_webhook_secret_enc: string | null;
  paymongo_connected_at: string | null;
  updated_by: string | null;
  updated_at: string;
};

export type DoctorPresenceRow = {
  member_id: string;
  clinic_id: string;
  status: PresenceStatus;
  last_seen_at: string;
  updated_at: string;
};

export type VideoConsultRow = {
  id: string;
  clinic_id: string;
  member_id: string | null;
  source: "on_demand" | "scheduled";
  status: VideoConsultStatus;
  full_name: string;
  mobile: string | null;
  birth_date: string | null;
  reason: string | null;
  consent_version: string | null;
  consent_at: string | null;
  fee_php: number | null;
  patient_id: string | null;
  appointment_id: string | null;
  join_hash: string;
  paymongo_session_id: string | null;
  paymongo_payment_id: string | null;
  payment_livemode: boolean | null;
  paid_at: string | null;
  meeting_id: string | null;
  waiting_since: string | null;
  call_started_at: string | null;
  call_ended_at: string | null;
  refund_reason: string | null;
  refund_id: string | null;
  refunded_at: string | null;
  expires_at: string | null;
  created_at: string;
};

export type Database = {
  public: {
    Tables: {
      clinics: Table<ClinicRow, "slug" | "name">;
      clinic_members: Table<ClinicMemberRow, "clinic_id" | "user_id" | "role">;
      patients: Table<PatientRow, "clinic_id" | "full_name">;
      appointments: Table<
        AppointmentRow,
        "clinic_id" | "patient_id" | "scheduled_at" | "visit_type"
      >;
      medical_records: Table<
        MedicalRecordRow,
        "clinic_id" | "patient_id" | "record_type" | "title"
      >;
      audit_logs: Table<AuditLogRow, "clinic_id" | "action" | "target_table">;
      clinic_drive_connections: Table<DriveConnectionRow, "clinic_id" | "refresh_token_enc" | "root_folder_id">;
      drive_folders: Table<DriveFolderRow, "clinic_id" | "patient_id" | "folder_id">;
      drive_backup_items: Table<DriveBackupItemRow, "record_id" | "clinic_id" | "status">;
      platform_admins: Table<PlatformAdminRow, "user_id">;
      sales_leads: Table<SalesLeadRow, "name" | "clinic_name">;
      sales_lead_notes: Table<SalesLeadNoteRow, "lead_id" | "body">;
      support_tickets: Table<
        SupportTicketRow,
        "product" | "tenant_id" | "tenant_name" | "requester_email" | "subject"
      >;
      support_messages: Table<SupportMessageRow, "ticket_id" | "author" | "body">;
      app_prices: Table<AppPriceRow, "product" | "tier" | "monthly_php" | "annual_monthly_php">;
      app_addon_prices: Table<AppAddonPriceRow, "product" | "code" | "name" | "billing" | "price_php">;
      app_price_changes: Table<AppPriceChangeRow, "product" | "tier" | "new_monthly_php" | "new_annual_monthly_php">;
      booking_notifications: Table<
        BookingNotificationRow,
        "clinic_id" | "appointment_id" | "channel" | "status" | "provider"
      >;
      visit_bills: Table<
        VisitBillRow,
        "clinic_id" | "appointment_id" | "patient_id" | "gross_php" | "patient_due_php" | "payment_method"
      >;
      subscription_payments: Table<SubscriptionPaymentRow, "clinic_id" | "provider" | "plan_tier" | "cycle" | "amount_php">;
      billing_email_log: Table<BillingEmailLogRow, "clinic_id" | "kind" | "period_key" | "status">;
      upgrade_catalog: Table<UpgradeCatalogRow, "code" | "name" | "billing_type" | "price_php">;
      clinic_addons: Table<ClinicAddonRow, "clinic_id" | "code" | "monthly_price_php">;
      clinic_upgrades: Table<ClinicUpgradeRow, "clinic_id" | "code" | "quantity" | "billing_type">;
      clinic_upgrade_requests: Table<ClinicUpgradeRequestRow, "clinic_id" | "code">;
      sales_invoices: Table<SalesInvoiceRow, "bill_to_name">;
      sales_invoice_items: Table<
        Omit<SalesInvoiceItemRow, "amount_php"> & { amount_php?: number },
        "invoice_id" | "description" | "billing_type" | "unit_price_php"
      >;
      addon_orders: Table<AddonOrderRow, "clinic_id" | "invoice_id" | "amount_php" | "method" | "reference" | "paid_on">;
      clinic_member_private: Table<ClinicMemberPrivateRow, "member_id" | "clinic_id">;
      sms_credit_ledger: Table<SmsCreditLedgerRow, "clinic_id" | "delta" | "balance_after" | "reason">;
      dispensary_batches: Table<DispensaryBatchRow, "clinic_id" | "medicine_name">;
      dispensary_sales: Table<DispensarySaleRow, "clinic_id">;
      chat_rooms: Table<ChatRoomRow, "clinic_id" | "kind">;
      chat_messages: Table<ChatMessageRow, "clinic_id" | "room_id">;
      chat_reads: Table<ChatReadRow, "room_id" | "user_id">;
      clinic_video_settings: Table<ClinicVideoSettingsRow, "clinic_id">;
      doctor_presence: Table<DoctorPresenceRow, "member_id" | "clinic_id">;
      video_consults: Table<VideoConsultRow, "clinic_id" | "source" | "status" | "full_name" | "join_hash">;
    };
    Views: { [_ in never]: never };
    Functions: {
      is_clinic_member: { Args: { target_clinic_id: string }; Returns: boolean };
      /** 035: online video consultation. */
      set_doctor_presence: { Args: { p_clinic_id: string; p_status: PresenceStatus }; Returns: PresenceStatus };
      public_video_doctors: { Args: { p_slug: string }; Returns: Json };
      video_consult_sweep: { Args: { p_clinic_id: string }; Returns: number };
      video_consult_request: {
        Args: {
          p_clinic_id: string;
          p_member_id: string;
          p_full_name: string;
          p_mobile: string;
          p_birth_date: string | null;
          p_reason: string | null;
          p_consent_version: string;
          p_join_hash: string;
        };
        Returns: VideoConsultRow;
      };
      video_consult_set_session: { Args: { p_id: string; p_session_id: string }; Returns: undefined };
      video_consult_mark_paid: {
        Args: { p_id: string; p_payment_id: string | null; p_amount_php: number; p_livemode: boolean };
        Returns: VideoConsultRow;
      };
      video_consult_mark_refunded: { Args: { p_id: string; p_refund_id: string | null; p_actor: string | null }; Returns: VideoConsultRow };
      video_consult_start: { Args: { p_id: string; p_meeting_id: string | null }; Returns: VideoConsultRow };
      video_consult_end: { Args: { p_id: string }; Returns: VideoConsultRow };
      video_consult_decline: { Args: { p_id: string }; Returns: VideoConsultRow };
      video_consult_for_appointment: { Args: { p_appointment_id: string; p_join_hash: string }; Returns: VideoConsultRow };
      video_consult_patient_consent: { Args: { p_id: string; p_consent_version: string }; Returns: undefined };
      is_clinic_owner: { Args: { target_clinic_id: string }; Returns: boolean };
      apply_subscription_payment: {
        Args: { p_payment_id: string; p_paid_at?: string; p_provider_payment_id?: string | null; p_method?: string | null };
        Returns: SubscriptionPaymentRow;
      };
      backup_tables: { Args: Record<string, never>; Returns: { table_name: string; key_columns: string[] | null }[] };
      suspend_lapsed_subscriptions: { Args: { p_now?: string }; Returns: string[] };
      get_public_clinic: {
        Args: { p_slug?: string | null; p_domain?: string | null };
        Returns: PublicClinic[];
      };
      get_booked_slots: {
        Args: { p_clinic_id: string; p_date: string; p_branch?: string | null };
        Returns: { scheduled_at: string; requested_doctor: string | null }[];
      };
      book_public_appointment: {
        Args: {
          p_clinic_id: string;
          p_full_name: string;
          p_mobile: string;
          p_scheduled_at: string;
          p_consent: boolean;
          p_birth_date?: string | null;
          p_branch?: string | null;
          p_doctor?: string | null;
          p_hmo?: string | null;
        };
        Returns: string;
      };
      set_queue_status: {
        Args: { p_appointment_id: string; p_status: AppointmentStatus };
        Returns: AppointmentRow;
      };
      add_walk_in: {
        Args: {
          p_clinic_id: string;
          p_full_name: string;
          p_mobile?: string | null;
          p_birth_date?: string | null;
          p_branch?: string | null;
          p_doctor?: string | null;
          p_hmo?: string | null;
        };
        Returns: AppointmentRow;
      };
      finalize_record_upload: {
        Args: {
          p_patient_id: string;
          p_storage_path: string;
          p_record_type: RecordType;
          p_title: string;
          p_appointment_id?: string | null;
        };
        Returns: MedicalRecordRow;
      };
      is_clinic_clinician: { Args: { target_clinic_id: string }; Returns: boolean };
      log_audit_event: {
        Args: {
          p_clinic_id: string;
          p_action: string;
          p_target_table: string;
          p_target_id?: string | null;
          p_details?: Json;
        };
        Returns: string;
      };
      record_booking_notification: {
        Args: {
          p_clinic_id: string;
          p_booking_ref: string;
          p_channel: "sms" | "email";
          p_status: ConfirmationStatus;
          p_provider: string;
          p_provider_message_id?: string | null;
          p_error_code?: string | null;
          p_kind?: "confirmation" | "reminder";
        };
        Returns: string;
      };
      /** 020: service role. Returns { dry_run, rows, inserted, skipped, errors: [{ row, error }] }. */
      admin_import_patients: {
        Args: { p_clinic_id: string; p_rows: Json; p_dry_run?: boolean; p_actor?: string | null };
        Returns: Json;
      };
      admin_import_medicines: {
        Args: { p_clinic_id: string; p_rows: Json; p_dry_run?: boolean; p_actor?: string | null };
        Returns: Json;
      };
      /** 020: owners. Stores theme_config.privacy. */
      set_clinic_privacy_contact: {
        Args: { p_clinic_id: string; p_dpo_name: string; p_dpo_email: string | null; p_dpo_phone: string | null };
        Returns: Json;
      };
      /** 019: service role. Balance after, or null when the SMS must not be sent. */
      spend_sms_credits: {
        Args: { p_clinic_id: string; p_booking_ref: string; p_reason: "confirmation" | "reminder"; p_credits?: number };
        Returns: number | null;
      };
      refund_sms_credits: {
        Args: { p_clinic_id: string; p_booking_ref: string; p_reason: "confirmation" | "reminder" };
        Returns: number | null;
      };
      adjust_sms_credits: {
        Args: { p_clinic_id: string; p_delta: number; p_note: string };
        Returns: number;
      };
      set_booking_email: {
        Args: { p_clinic_id: string; p_booking_ref: string; p_email: string };
        Returns: undefined;
      };
      /** 012: patient cancel/reschedule link. Results are JSON objects with ok or error. */
      issue_manage_token: {
        Args: { p_clinic_id: string; p_booking_ref: string; p_mobile: string };
        Returns: string;
      };
      issue_reminder_manage_token: { Args: { p_appointment_id: string }; Returns: string };
      get_managed_booking: { Args: { p_code: string; p_last4: string }; Returns: Json };
      cancel_booking_by_patient: { Args: { p_code: string; p_last4: string; p_reason?: string | null }; Returns: Json };
      reschedule_booking_by_patient: { Args: { p_code: string; p_last4: string; p_new_at: string }; Returns: Json };
      get_online_booking_counts: {
        Args: { p_clinic_id: string; p_from: string; p_to: string };
        Returns: { day: string; branch_name: string | null; requested_doctor: string | null; bookings: number }[];
      };
      clinic_has_billing: { Args: { target_clinic_id: string }; Returns: boolean };
      record_visit_bill: {
        Args: {
          p_appointment_id: string;
          p_gross_php: number;
          p_payment_method: PaymentMethod;
          p_paid_php?: number | null;
          p_or_number?: string | null;
          p_hmo_provider?: string | null;
          p_hmo_loa_code?: string | null;
          p_hmo_covered_php?: number;
          p_senior_pwd_id?: string | null;
        };
        Returns: VisitBillRow;
      };
      void_visit_bill: { Args: { p_bill_id: string; p_reason: string }; Returns: VisitBillRow };
      set_hmo_claim_status: {
        Args: { p_clinic_id: string; p_bill_ids: string[]; p_status: HmoClaimStatus; p_on?: string | null };
        Returns: number;
      };
      set_billing_vat_registered: { Args: { p_clinic_id: string; p_enabled: boolean }; Returns: undefined };
      clinic_has_reports: { Args: { target_clinic_id: string }; Returns: boolean };
      clinic_report: {
        Args: { p_clinic_id: string; p_from: string; p_to: string; p_branch?: string | null };
        Returns: Json;
      };
      due_reminder_rows: { Args: { p_day: string; p_clinic_id?: string | null }; Returns: DueReminderRow[] };
      claim_due_reminders: { Args: { p_day: string; p_limit?: number }; Returns: DueReminderRow[] };
      save_clinical_note: {
        Args: { p_appointment_id: string; p_record_type: RecordType; p_title: string; p_notes: string; p_rest_days?: number | null };
        Returns: MedicalRecordRow;
      };
      is_platform_admin: { Args: Record<PropertyKey, never>; Returns: boolean };
      plan_max_branches: { Args: { p_tier: PlanTier }; Returns: number };
      update_clinic_site: { Args: { p_clinic_id: string; p_theme: Json }; Returns: Json };
      save_member_profile: {
        Args: {
          p_member_id: string;
          p_display_name: string | null;
          p_contact_email: string | null;
          p_mobile: string | null;
          p_home_address: string | null;
          p_birthday: string | null;
          p_consent?: boolean;
        };
        Returns: undefined;
      };
      get_clinic_members: { Args: { p_clinic_id: string }; Returns: ClinicMemberWithEmail[] };
      submit_sales_lead: {
        Args: {
          p_name: string;
          p_clinic_name: string;
          p_specialty: string | null;
          p_city: string | null;
          p_mobile: string;
          p_email?: string | null;
          p_doctors?: number | null;
          p_branches?: number | null;
          p_message?: string | null;
        };
        Returns: string;
      };
      apply_clinic_upgrade: {
        Args: { p_clinic_id: string; p_code: string; p_quantity?: number; p_invoice_item_id?: string | null; p_actor?: string | null };
        Returns: ClinicUpgradeRow;
      };
      remove_clinic_addon: {
        Args: { p_clinic_id: string; p_code: string; p_quantity?: number; p_actor?: string | null };
        Returns: ClinicUpgradeRow;
      };
      pay_sales_invoice: {
        Args: { p_invoice_id: string; p_reference?: string | null; p_actor?: string | null };
        Returns: SalesInvoiceRow;
      };
      request_clinic_upgrade: {
        Args: { p_clinic_id: string; p_code: string; p_quantity?: number; p_note?: string | null };
        Returns: ClinicUpgradeRequestRow;
      };
      verify_medical_cert: { Args: { p_slug: string; p_code: string }; Returns: Json };
      update_doctor_profile: {
        Args: {
          p_member_id: string;
          p_display_name: string | null;
          p_prc_number: string | null;
          p_ptr_number: string | null;
          p_s2_number: string | null;
          p_specialty: string | null;
        };
        Returns: ClinicMemberRow;
      };
      update_clinic_rx_details: { Args: { p_clinic_id: string; p_address: string | null; p_phone: string | null }; Returns: undefined };
      /** 016: patient portal, teleconsult, pay-to-unlock. */
      issue_portal_link: { Args: { p_patient_id: string }; Returns: string };
      revoke_portal_link: { Args: { p_patient_id: string }; Returns: undefined };
      get_patient_portal: { Args: { p_code: string; p_last4: string }; Returns: Json };
      portal_document_access: { Args: { p_code: string; p_last4: string; p_record_id: string }; Returns: Json };
      portal_payment_target: { Args: { p_code: string; p_last4: string; p_appointment_id: string }; Returns: Json };
      record_payment_proof: { Args: { p_appointment_id: string; p_path: string }; Returns: undefined };
      set_appointment_teleconsult: {
        Args: { p_appointment_id: string; p_consult_type: string; p_meeting_url: string | null; p_hold_documents: boolean };
        Returns: AppointmentRow;
      };
      set_appointment_paid: {
        Args: { p_appointment_id: string; p_paid: boolean };
        Returns: AppointmentRow;
      };
      /** 017: QR arrival check-in. */
      public_check_in: {
        Args: { p_clinic_id: string; p_full_name: string; p_mobile: string; p_branch?: string | null; p_walk_in?: boolean };
        Returns: Json;
      };
      public_queue_board: { Args: { p_clinic_id: string; p_branch?: string | null }; Returns: Json };
      /** 018: dispensary. */
      dispensary_receive_stock: {
        Args: {
          p_clinic_id: string;
          p_medicine: string;
          p_generic: string | null;
          p_lot: string | null;
          p_expiry: string;
          p_boxes: number;
          p_tablets_per_box: number;
          p_price_per_tablet: number;
          p_vat_exempt_eligible?: boolean;
        };
        Returns: DispensaryBatchRow;
      };
      dispensary_open_box: { Args: { p_batch_id: string }; Returns: DispensaryBatchRow };
      dispensary_adjust_stock: {
        Args: { p_batch_id: string; p_boxes: number; p_loose: number; p_reason: string };
        Returns: DispensaryBatchRow;
      };
      dispense_sale: {
        Args: {
          p_clinic_id: string;
          p_items: Json;
          p_discount_type?: string;
          p_discount_id?: string | null;
          p_patient_id?: string | null;
          p_appointment_id?: string | null;
        };
        Returns: DispensarySaleRow;
      };
      clinic_has_dispensary: { Args: { target_clinic_id: string }; Returns: boolean };
      clinic_has_templates: { Args: { target_clinic_id: string }; Returns: boolean };
      clinic_has_chat: { Args: { target_clinic_id: string }; Returns: boolean };
      chat_room_list: {
        Args: { p_clinic_id: string };
        Returns: {
          room_id: string;
          kind: ChatRoomKind;
          other_user_id: string | null;
          last_message_at: string | null;
          unread_count: number;
        }[];
      };
      chat_unread_total: { Args: { p_clinic_id: string }; Returns: number };
      chat_roster: { Args: { p_clinic_id: string }; Returns: { user_id: string; role: MemberRole; name: string }[] };
      open_direct_room: { Args: { p_clinic_id: string; p_other_user_id: string }; Returns: string };
      send_chat_message: {
        Args: {
          p_room_id: string;
          p_body: string;
          p_patient_id?: string | null;
          p_file_path?: string | null;
          p_file_name?: string | null;
        };
        Returns: ChatMessageRow;
      };
      edit_chat_message: { Args: { p_message_id: string; p_body: string }; Returns: ChatMessageRow };
      delete_chat_message: { Args: { p_message_id: string }; Returns: string | null };
      mark_chat_room_read: { Args: { p_room_id: string }; Returns: undefined };
      drive_pending_records: {
        Args: { p_clinic_id: string; p_limit?: number };
        Returns: MedicalRecordRow[];
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
