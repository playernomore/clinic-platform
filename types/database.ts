// Hand-written to match supabase/migrations/001_init.sql, 002_public_booking.sql
// 003_queue_and_records.sql, 004_consult_audit_drive.sql, 005_admin_settings.sql (and later, incl. 011_sales_leads.sql).
// Regenerate with `supabase gen types typescript --local > types/database.ts`
// once a Supabase project is linked.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type PlanTier = "A" | "B" | "C";
export type MemberRole = "owner" | "doctor" | "secretary";
export type ClinicStatus = "active" | "suspended";
export type VisitType = "online_booking" | "walk_in";
export type AppointmentStatus =
  | "scheduled"
  | "waiting"
  | "in_consult"
  | "completed"
  | "cancelled"
  | "no_show";
export type RecordType = "soap_note" | "lab_result" | "imaging" | "prescription" | "medical_cert";

export type LeadStatus = "new" | "contacted" | "demo_scheduled" | "demo_done" | "won" | "lost";
export type LeadSource = "website" | "manual";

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
  /** 006: paid SMS confirmation add-on, platform-set. */
  sms_addon_enabled: boolean;
  /** 008: paid Reports add-on for Package A/B (Package C always has reports). */
  reports_addon_enabled: boolean;
  theme_config: Json;
  /** 005 */
  status: ClinicStatus;
  created_at: string;
};

export type ClinicMemberRow = {
  id: string;
  clinic_id: string;
  user_id: string;
  role: MemberRole;
  is_active: boolean;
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
  created_at: string;
};

export type ConfirmationStatus = "sent" | "failed" | "skipped";

/** 007: a visit due for its day-before reminder. */
export type DueReminderRow = {
  appointment_id: string;
  clinic_id: string;
  clinic_name: string;
  theme_config: Json;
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

export type PlatformAdminRow = { user_id: string; created_at: string };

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
      booking_notifications: Table<
        BookingNotificationRow,
        "clinic_id" | "appointment_id" | "channel" | "status" | "provider"
      >;
    };
    Views: { [_ in never]: never };
    Functions: {
      is_clinic_member: { Args: { target_clinic_id: string }; Returns: boolean };
      is_clinic_owner: { Args: { target_clinic_id: string }; Returns: boolean };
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
      set_booking_email: {
        Args: { p_clinic_id: string; p_booking_ref: string; p_email: string };
        Returns: undefined;
      };
      clinic_has_reports: { Args: { target_clinic_id: string }; Returns: boolean };
      clinic_report: {
        Args: { p_clinic_id: string; p_from: string; p_to: string; p_branch?: string | null };
        Returns: Json;
      };
      due_reminder_rows: { Args: { p_day: string; p_clinic_id?: string | null }; Returns: DueReminderRow[] };
      claim_due_reminders: { Args: { p_day: string; p_limit?: number }; Returns: DueReminderRow[] };
      save_clinical_note: {
        Args: { p_appointment_id: string; p_record_type: RecordType; p_title: string; p_notes: string };
        Returns: MedicalRecordRow;
      };
      is_platform_admin: { Args: Record<PropertyKey, never>; Returns: boolean };
      plan_max_branches: { Args: { p_tier: PlanTier }; Returns: number };
      update_clinic_site: { Args: { p_clinic_id: string; p_theme: Json }; Returns: Json };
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
      drive_pending_records: {
        Args: { p_clinic_id: string; p_limit?: number };
        Returns: MedicalRecordRow[];
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
