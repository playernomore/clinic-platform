// Hand-written to match supabase/migrations/001_init.sql.
// Regenerate with `supabase gen types typescript --local > types/database.ts`
// once a Supabase project is linked.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type PlanTier = "A" | "B" | "C";
export type MemberRole = "owner" | "doctor" | "secretary";
export type VisitType = "online_booking" | "walk_in";
export type AppointmentStatus =
  | "scheduled"
  | "waiting"
  | "in_consult"
  | "completed"
  | "cancelled"
  | "no_show";
export type RecordType = "soap_note" | "lab_result" | "imaging" | "prescription" | "medical_cert";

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
  theme_config: Json;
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
  created_at: string;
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
>;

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
    };
    Views: { [_ in never]: never };
    Functions: {
      is_clinic_member: { Args: { target_clinic_id: string }; Returns: boolean };
      is_clinic_owner: { Args: { target_clinic_id: string }; Returns: boolean };
      get_public_clinic: {
        Args: { p_slug?: string | null; p_domain?: string | null };
        Returns: PublicClinic[];
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
