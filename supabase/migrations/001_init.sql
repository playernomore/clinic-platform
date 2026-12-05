-- =============================================================================
-- 001_init.sql — Multi-tenant clinic platform foundation
-- Tables, helper functions, Row-Level Security, plan-limit enforcement and
-- Storage buckets. Compliant-by-default posture for RA 10173 (Data Privacy Act).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Tenants (Clinics) & Subscription Quotas
-- -----------------------------------------------------------------------------
CREATE TABLE public.clinics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  custom_domain TEXT UNIQUE,
  name TEXT NOT NULL,
  plan_tier TEXT NOT NULL DEFAULT 'A' CHECK (plan_tier IN ('A', 'B', 'C')),
  max_doctors INT NOT NULL DEFAULT 1,
  max_staff INT NOT NULL DEFAULT 2,
  storage_quota_bytes BIGINT NOT NULL DEFAULT 16106127360,
  storage_used_bytes BIGINT NOT NULL DEFAULT 0,
  drive_sync_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  theme_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 2. Staff & Doctor Memberships
-- -----------------------------------------------------------------------------
CREATE TABLE public.clinic_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'doctor', 'secretary')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (clinic_id, user_id)
);
CREATE INDEX idx_clinic_members_user ON public.clinic_members(user_id);

-- -----------------------------------------------------------------------------
-- 3. Patients (Scoped per Clinic)
-- -----------------------------------------------------------------------------
CREATE TABLE public.patients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  birth_date DATE,
  sex TEXT,
  mobile_number TEXT,
  senior_pwd_id TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_patients_clinic ON public.patients(clinic_id);

-- -----------------------------------------------------------------------------
-- 4. Appointments & Live Waiting-Room Queue
-- -----------------------------------------------------------------------------
CREATE TABLE public.appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  doctor_id UUID REFERENCES public.clinic_members(id),
  scheduled_at TIMESTAMPTZ NOT NULL,
  visit_type TEXT NOT NULL CHECK (visit_type IN ('online_booking', 'walk_in')),
  queue_number INT,
  status TEXT NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'waiting', 'in_consult', 'completed', 'cancelled', 'no_show')),
  hmo_provider TEXT,
  fee_php NUMERIC(10,2),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_appointments_clinic_date ON public.appointments(clinic_id, scheduled_at);

-- -----------------------------------------------------------------------------
-- 5. Medical Records & File Metadata
-- -----------------------------------------------------------------------------
CREATE TABLE public.medical_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  appointment_id UUID REFERENCES public.appointments(id),
  record_type TEXT NOT NULL CHECK (record_type IN ('soap_note', 'lab_result', 'imaging', 'prescription', 'medical_cert')),
  title TEXT NOT NULL,
  clinical_notes TEXT,
  storage_path TEXT,
  file_size_bytes BIGINT DEFAULT 0,
  mime_type TEXT,
  uploaded_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_records_clinic_patient ON public.medical_records(clinic_id, patient_id);

-- -----------------------------------------------------------------------------
-- 6. RA 10173 Compliance Audit Trail
-- -----------------------------------------------------------------------------
CREATE TABLE public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES auth.users(id),
  action TEXT NOT NULL,
  target_table TEXT NOT NULL,
  target_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_audit_clinic ON public.audit_logs(clinic_id, created_at DESC);

-- =============================================================================
-- Helper functions
-- SECURITY DEFINER functions pin search_path so they cannot be hijacked.
-- =============================================================================
CREATE OR REPLACE FUNCTION public.is_clinic_member(target_clinic_id UUID)
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.clinic_members
    WHERE clinic_id = target_clinic_id
      AND user_id = auth.uid()
      AND is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_clinic_owner(target_clinic_id UUID)
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.clinic_members
    WHERE clinic_id = target_clinic_id
      AND user_id = auth.uid()
      AND role = 'owner'
      AND is_active = TRUE
  );
$$;

-- Public directory lookup used by tenant routing and the public clinic site.
-- Exposes only non-sensitive branding/plan fields; never patient data.
CREATE OR REPLACE FUNCTION public.get_public_clinic(p_slug TEXT DEFAULT NULL, p_domain TEXT DEFAULT NULL)
RETURNS TABLE (
  id UUID,
  slug TEXT,
  custom_domain TEXT,
  name TEXT,
  plan_tier TEXT,
  max_doctors INT,
  max_staff INT,
  storage_quota_bytes BIGINT,
  drive_sync_enabled BOOLEAN,
  theme_config JSONB
)
LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = public
AS $$
  SELECT c.id, c.slug, c.custom_domain, c.name, c.plan_tier, c.max_doctors, c.max_staff,
         c.storage_quota_bytes, c.drive_sync_enabled, c.theme_config
  FROM public.clinics c
  WHERE (p_slug IS NOT NULL AND c.slug = lower(p_slug))
     OR (p_domain IS NOT NULL AND c.custom_domain = lower(p_domain))
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_public_clinic(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_clinic(TEXT, TEXT) TO anon, authenticated;

-- =============================================================================
-- Plan-limit enforcement: active doctors <= max_doctors, active secretaries <= max_staff.
-- Owners are not counted against either limit.
-- =============================================================================
CREATE OR REPLACE FUNCTION public.enforce_member_limits()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit INT;
  v_count INT;
BEGIN
  IF NEW.is_active IS NOT TRUE OR NEW.role = 'owner' THEN
    RETURN NEW;
  END IF;

  IF NEW.role = 'doctor' THEN
    SELECT max_doctors INTO v_limit FROM public.clinics WHERE id = NEW.clinic_id;
  ELSE
    SELECT max_staff INTO v_limit FROM public.clinics WHERE id = NEW.clinic_id;
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM public.clinic_members
  WHERE clinic_id = NEW.clinic_id
    AND role = NEW.role
    AND is_active = TRUE
    AND id <> NEW.id;

  IF v_count >= v_limit THEN
    RAISE EXCEPTION 'Plan limit reached: this clinic allows % active %(s)', v_limit, NEW.role
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_enforce_member_limits
  BEFORE INSERT OR UPDATE OF role, is_active, clinic_id ON public.clinic_members
  FOR EACH ROW EXECUTE FUNCTION public.enforce_member_limits();

-- =============================================================================
-- Row-Level Security
-- =============================================================================
ALTER TABLE public.clinics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medical_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Clinics: members can read their own clinic. Plan tier and quotas are changed
-- only by the platform (service role), never by clinic users.
CREATE POLICY "Members read own clinic" ON public.clinics
  FOR SELECT TO authenticated
  USING (public.is_clinic_member(id));

-- Memberships: users see their own memberships and their clinic's roster;
-- only clinic owners add, change or remove members.
CREATE POLICY "Members read clinic roster" ON public.clinic_members
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_clinic_member(clinic_id));

CREATE POLICY "Owners insert members" ON public.clinic_members
  FOR INSERT TO authenticated
  WITH CHECK (public.is_clinic_owner(clinic_id));

CREATE POLICY "Owners update members" ON public.clinic_members
  FOR UPDATE TO authenticated
  USING (public.is_clinic_owner(clinic_id))
  WITH CHECK (public.is_clinic_owner(clinic_id));

CREATE POLICY "Owners delete members" ON public.clinic_members
  FOR DELETE TO authenticated
  USING (public.is_clinic_owner(clinic_id));

CREATE POLICY "Members manage clinic patients" ON public.patients
  FOR ALL TO authenticated
  USING (public.is_clinic_member(clinic_id))
  WITH CHECK (public.is_clinic_member(clinic_id));

CREATE POLICY "Members manage clinic appointments" ON public.appointments
  FOR ALL TO authenticated
  USING (public.is_clinic_member(clinic_id))
  WITH CHECK (public.is_clinic_member(clinic_id));

CREATE POLICY "Members manage clinic records" ON public.medical_records
  FOR ALL TO authenticated
  USING (public.is_clinic_member(clinic_id))
  WITH CHECK (public.is_clinic_member(clinic_id));

-- Audit trail is append-only: members can read and insert their own entries,
-- nobody (except the service role) can update or delete them.
CREATE POLICY "Members read clinic audit trail" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.is_clinic_member(clinic_id));

CREATE POLICY "Members append audit entries" ON public.audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (public.is_clinic_member(clinic_id) AND actor_id = auth.uid());

-- =============================================================================
-- Storage buckets & policies
-- patient-records paths: {clinic_id}/{patient_id}/{uuid}.pdf  (no names / PII)
-- clinic-public paths:   {clinic_id}/...
-- =============================================================================
INSERT INTO storage.buckets (id, name, public)
VALUES
  ('clinic-public', 'clinic-public', TRUE),
  ('patient-records', 'patient-records', FALSE)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Clinic staff access own clinic files" ON storage.objects
  FOR ALL TO authenticated
  USING (
    bucket_id = 'patient-records'
    AND public.is_clinic_member(((storage.foldername(name))[1])::uuid)
  )
  WITH CHECK (
    bucket_id = 'patient-records'
    AND public.is_clinic_member(((storage.foldername(name))[1])::uuid)
  );

-- Public bucket objects are readable by anyone via their public URL;
-- only clinic members may write into their own clinic folder.
CREATE POLICY "Clinic staff manage own public assets" ON storage.objects
  FOR ALL TO authenticated
  USING (
    bucket_id = 'clinic-public'
    AND public.is_clinic_member(((storage.foldername(name))[1])::uuid)
  )
  WITH CHECK (
    bucket_id = 'clinic-public'
    AND public.is_clinic_member(((storage.foldername(name))[1])::uuid)
  );
