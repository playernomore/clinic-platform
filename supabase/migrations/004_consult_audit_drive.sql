-- =============================================================================
-- 004_consult_audit_drive.sql — Doctor consult notes, RA 10173 audit trail,
-- patient exports and optional Google Drive backup (Sprint 4)
--
--   * is_clinic_clinician(): owner or doctor
--   * medical_records RLS: written clinical notes are visible to clinicians
--     only; secretaries keep uploading and opening files
--   * save_clinical_note()  -> SOAP note / prescription / medical certificate
--   * audit_logs.details + log_audit_event() (actor is always auth.uid())
--   * patient-exports bucket: short-lived ZIPs, not counted against the quota
--   * clinic_drive_connections, drive_folders, drive_backup_items:
--     service role only (they hold an encrypted Google refresh token)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Roles
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_clinic_clinician(target_clinic_id UUID)
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.clinic_members
    WHERE clinic_id = target_clinic_id
      AND user_id = auth.uid()
      AND role IN ('owner', 'doctor')
      AND is_active = TRUE
  );
$$;

-- -----------------------------------------------------------------------------
-- 2. Medical records: clinical note text is for owners and doctors only.
-- A row with clinical_notes IS NULL is a file (lab result, imaging, scanned
-- prescription) that the front desk may upload and open, as in Sprint 3.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Members manage clinic records" ON public.medical_records;

CREATE POLICY "Members read clinic records" ON public.medical_records
  FOR SELECT TO authenticated
  USING (
    public.is_clinic_member(clinic_id)
    AND (clinical_notes IS NULL OR public.is_clinic_clinician(clinic_id))
  );

CREATE POLICY "Members add clinic records" ON public.medical_records
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_clinic_member(clinic_id)
    AND (clinical_notes IS NULL OR public.is_clinic_clinician(clinic_id))
  );

CREATE POLICY "Members update clinic records" ON public.medical_records
  FOR UPDATE TO authenticated
  USING (
    public.is_clinic_member(clinic_id)
    AND (clinical_notes IS NULL OR public.is_clinic_clinician(clinic_id))
  )
  WITH CHECK (
    public.is_clinic_member(clinic_id)
    AND (clinical_notes IS NULL OR public.is_clinic_clinician(clinic_id))
  );

CREATE POLICY "Clinicians delete clinic records" ON public.medical_records
  FOR DELETE TO authenticated
  USING (public.is_clinic_clinician(clinic_id));

-- -----------------------------------------------------------------------------
-- 3. Audit trail: structured details, and one way for the app to write it.
-- -----------------------------------------------------------------------------
ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS details JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_audit_clinic_action
  ON public.audit_logs(clinic_id, action, created_at DESC);

-- Members may no longer insert rows directly; they go through
-- log_audit_event(), which fixes the actor and checks the action name.
DROP POLICY IF EXISTS "Members append audit entries" ON public.audit_logs;

CREATE OR REPLACE FUNCTION public.log_audit_event(
  p_clinic_id UUID,
  p_action TEXT,
  p_target_table TEXT,
  p_target_id UUID DEFAULT NULL,
  p_details JSONB DEFAULT '{}'::jsonb
)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER VOLATILE
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_clinic_member(p_clinic_id) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = '22023';
  END IF;
  IF p_action !~ '^[a-z_]+(\.[a-z_]+){1,3}$' OR char_length(p_action) > 64 THEN
    RAISE EXCEPTION 'invalid_action' USING ERRCODE = '22023';
  END IF;
  IF p_target_table NOT IN ('patients', 'appointments', 'medical_records', 'clinics', 'audit_logs') THEN
    RAISE EXCEPTION 'invalid_target' USING ERRCODE = '22023';
  END IF;
  IF p_details IS NULL OR jsonb_typeof(p_details) <> 'object' OR pg_column_size(p_details) > 2048 THEN
    RAISE EXCEPTION 'invalid_details' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (p_clinic_id, auth.uid(), p_action, p_target_table, p_target_id, p_details)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.log_audit_event(UUID, TEXT, TEXT, UUID, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.log_audit_event(UUID, TEXT, TEXT, UUID, JSONB) TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. Consult notes. Notes are append-only from the app: a correction is a new
-- note ("amended"), so the chart keeps what was written and when.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_clinical_note(
  p_appointment_id UUID,
  p_record_type TEXT,
  p_title TEXT,
  p_notes TEXT
)
RETURNS public.medical_records
LANGUAGE plpgsql SECURITY DEFINER VOLATILE
SET search_path = public
AS $$
DECLARE
  v_appt public.appointments;
  v_title TEXT := btrim(regexp_replace(coalesce(p_title, ''), '\s+', ' ', 'g'));
  v_notes TEXT := btrim(coalesce(p_notes, ''));
  v_record public.medical_records;
BEGIN
  SELECT * INTO v_appt FROM public.appointments WHERE id = p_appointment_id;
  IF NOT FOUND OR NOT public.is_clinic_member(v_appt.clinic_id) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = '22023';
  END IF;
  IF NOT public.is_clinic_clinician(v_appt.clinic_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '22023';
  END IF;
  IF v_appt.status NOT IN ('waiting', 'in_consult', 'completed') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = '22023';
  END IF;
  IF p_record_type NOT IN ('soap_note', 'prescription', 'medical_cert') THEN
    RAISE EXCEPTION 'invalid_type' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_title) < 1 OR char_length(v_title) > 160 THEN
    RAISE EXCEPTION 'invalid_title' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_notes) < 1 OR char_length(v_notes) > 20000 THEN
    RAISE EXCEPTION 'invalid_notes' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.medical_records (
    clinic_id, patient_id, appointment_id, record_type, title, clinical_notes, uploaded_by
  ) VALUES (
    v_appt.clinic_id, v_appt.patient_id, v_appt.id, p_record_type, v_title, v_notes, auth.uid()
  )
  RETURNING * INTO v_record;

  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (v_appt.clinic_id, auth.uid(), 'medical_record.written', 'medical_records', v_record.id,
          jsonb_build_object('record_type', p_record_type, 'appointment_id', v_appt.id));

  RETURN v_record;
END;
$$;

REVOKE ALL ON FUNCTION public.save_clinical_note(UUID, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_clinical_note(UUID, TEXT, TEXT, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. Patient exports: {clinic_id}/{uuid}.zip, private, clinicians only.
-- Not in patient-records, so track_record_storage ignores them (no quota).
-- The app deletes exports older than 24 hours.
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('patient-exports', 'patient-exports', FALSE, 1073741824, ARRAY['application/zip'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Clinicians manage own clinic exports" ON storage.objects;
CREATE POLICY "Clinicians manage own clinic exports" ON storage.objects
  FOR ALL TO authenticated
  USING (
    bucket_id = 'patient-exports'
    AND public.is_clinic_clinician(public.object_clinic_id(name))
  )
  WITH CHECK (
    bucket_id = 'patient-exports'
    AND public.is_clinic_clinician(public.object_clinic_id(name))
  );

-- -----------------------------------------------------------------------------
-- 6. Google Drive backup (Package B and C, clinics.drive_sync_enabled).
-- RLS on, no policies: only the service role (server code, cron) reads or
-- writes these. Owners see status through the app, never the token.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.clinic_drive_connections (
  clinic_id UUID PRIMARY KEY REFERENCES public.clinics(id) ON DELETE CASCADE,
  google_email TEXT,
  refresh_token_enc TEXT NOT NULL,
  root_folder_id TEXT NOT NULL,
  connected_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_run_at TIMESTAMPTZ,
  last_run_status TEXT CHECK (last_run_status IN ('ok', 'partial', 'failed')),
  last_error TEXT
);

-- One Drive folder per patient, named by patient id (no names in Drive paths).
CREATE TABLE IF NOT EXISTS public.drive_folders (
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  folder_id TEXT NOT NULL,
  PRIMARY KEY (clinic_id, patient_id)
);

CREATE TABLE IF NOT EXISTS public.drive_backup_items (
  record_id UUID PRIMARY KEY REFERENCES public.medical_records(id) ON DELETE CASCADE,
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('done', 'failed')),
  drive_file_id TEXT,
  attempts INT NOT NULL DEFAULT 1,
  last_error TEXT,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_drive_items_clinic ON public.drive_backup_items(clinic_id, status);

ALTER TABLE public.clinic_drive_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.drive_folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.drive_backup_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.clinic_drive_connections, public.drive_folders, public.drive_backup_items FROM anon, authenticated;

-- Records not yet in Drive for a clinic, oldest first (used by the backup job).
CREATE OR REPLACE FUNCTION public.drive_pending_records(p_clinic_id UUID, p_limit INT DEFAULT 50)
RETURNS SETOF public.medical_records
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT r.* FROM public.medical_records r
  LEFT JOIN public.drive_backup_items i ON i.record_id = r.id
  WHERE r.clinic_id = p_clinic_id
    AND (i.record_id IS NULL OR (i.status = 'failed' AND i.attempts < 5))
  ORDER BY r.created_at
  LIMIT greatest(1, least(p_limit, 500));
$$;

REVOKE ALL ON FUNCTION public.drive_pending_records(UUID, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.drive_pending_records(UUID, INT) TO service_role;
