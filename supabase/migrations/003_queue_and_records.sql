-- =============================================================================
-- 003_queue_and_records.sql — Front desk live queue & direct-to-storage records
-- (Sprint 3)
--
--   * appointments: queue timestamps + queue_date, Realtime publication
--   * set_queue_status()  -> the only way the app moves a visit through the queue
--   * add_walk_in()       -> walk-in patient + visit, straight into Waiting
--   * storage.objects trigger keeps clinics.storage_used_bytes in step
--   * finalize_record_upload() -> trusted size from storage, quota re-check,
--                                 medical_records row + audit entry
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Queue columns
-- -----------------------------------------------------------------------------
ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS queue_date DATE,
  ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS consult_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;

-- Backfill rows numbered before this migration (seed data).
UPDATE public.appointments
SET queue_date = (scheduled_at AT TIME ZONE 'Asia/Manila')::date
WHERE queue_number IS NOT NULL AND queue_date IS NULL;

-- One number per clinic, branch and Manila day.
CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_queue_number
  ON public.appointments (clinic_id, coalesce(branch_name, ''), queue_date, queue_number)
  WHERE queue_number IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 2. Realtime: the front desk board and TV display subscribe to appointments.
-- Supabase Realtime applies RLS ("Members manage clinic appointments"), so a
-- member only receives rows of their own clinic.
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'appointments'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.appointments;
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. Queue transitions. Mirrors lib/queue/rules.ts — keep the two in sync.
--   scheduled  -> waiting | cancelled | no_show
--   waiting    -> in_consult | no_show | cancelled
--   in_consult -> completed | waiting            (send back)
--   completed  -> in_consult                     (reopen)
--   no_show    -> waiting                        (arrived late)
--   cancelled  -> scheduled                      (restore)
-- Entering "waiting" needs a visit dated today (Manila) and assigns the next
-- queue number when the visit has none.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_queue_status(p_appointment_id UUID, p_status TEXT)
RETURNS public.appointments
LANGUAGE plpgsql SECURITY DEFINER VOLATILE
SET search_path = public
AS $$
DECLARE
  v_appt public.appointments;
  v_today DATE := (NOW() AT TIME ZONE 'Asia/Manila')::date;
  v_allowed BOOLEAN;
BEGIN
  SELECT * INTO v_appt FROM public.appointments WHERE id = p_appointment_id FOR UPDATE;
  IF NOT FOUND OR NOT public.is_clinic_member(v_appt.clinic_id) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = '22023';
  END IF;

  IF v_appt.status = p_status THEN
    RETURN v_appt; -- idempotent: two desks pressing the same button
  END IF;

  v_allowed := CASE v_appt.status
    WHEN 'scheduled'  THEN p_status IN ('waiting', 'cancelled', 'no_show')
    WHEN 'waiting'    THEN p_status IN ('in_consult', 'no_show', 'cancelled')
    WHEN 'in_consult' THEN p_status IN ('completed', 'waiting')
    WHEN 'completed'  THEN p_status IN ('in_consult')
    WHEN 'no_show'    THEN p_status IN ('waiting')
    WHEN 'cancelled'  THEN p_status IN ('scheduled')
    ELSE FALSE
  END;
  IF NOT v_allowed THEN
    RAISE EXCEPTION 'invalid_transition' USING ERRCODE = '22023';
  END IF;

  IF p_status = 'waiting' AND v_appt.queue_number IS NULL THEN
    IF (v_appt.scheduled_at AT TIME ZONE 'Asia/Manila')::date <> v_today THEN
      RAISE EXCEPTION 'not_today' USING ERRCODE = '22023';
    END IF;
    -- Serialise numbering per clinic + branch + day.
    PERFORM pg_advisory_xact_lock(
      hashtext('queue:' || v_appt.clinic_id::text || ':' || coalesce(v_appt.branch_name, '') || ':' || v_today::text)
    );
    SELECT coalesce(max(queue_number), 0) + 1 INTO v_appt.queue_number
    FROM public.appointments
    WHERE clinic_id = v_appt.clinic_id
      AND coalesce(branch_name, '') = coalesce(v_appt.branch_name, '')
      AND queue_date = v_today;
    v_appt.queue_date := v_today;
  END IF;

  UPDATE public.appointments SET
    status = p_status,
    queue_number = v_appt.queue_number,
    queue_date = v_appt.queue_date,
    checked_in_at = CASE WHEN p_status = 'waiting' THEN coalesce(checked_in_at, NOW()) ELSE checked_in_at END,
    consult_started_at = CASE
      WHEN p_status = 'in_consult' THEN coalesce(consult_started_at, NOW())
      WHEN p_status = 'waiting' THEN NULL
      ELSE consult_started_at END,
    completed_at = CASE WHEN p_status = 'completed' THEN NOW() WHEN p_status = 'in_consult' THEN NULL ELSE completed_at END
  WHERE id = p_appointment_id
  RETURNING * INTO v_appt;

  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id)
  VALUES (v_appt.clinic_id, auth.uid(), 'queue.status.' || p_status, 'appointments', v_appt.id);

  RETURN v_appt;
END;
$$;

REVOKE ALL ON FUNCTION public.set_queue_status(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_queue_status(UUID, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. Walk-ins: re-use the chart when name + mobile match (same rule as public
-- booking), otherwise create the patient; the visit goes straight to Waiting.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.add_walk_in(
  p_clinic_id UUID,
  p_full_name TEXT,
  p_mobile TEXT DEFAULT NULL,
  p_birth_date DATE DEFAULT NULL,
  p_branch TEXT DEFAULT NULL,
  p_doctor TEXT DEFAULT NULL,
  p_hmo TEXT DEFAULT NULL
)
RETURNS public.appointments
LANGUAGE plpgsql SECURITY DEFINER VOLATILE
SET search_path = public
AS $$
DECLARE
  v_name TEXT := btrim(regexp_replace(coalesce(p_full_name, ''), '\s+', ' ', 'g'));
  v_mobile TEXT := nullif(regexp_replace(coalesce(p_mobile, ''), '[^0-9]', '', 'g'), '');
  v_patient_id UUID;
  v_id UUID;
BEGIN
  IF NOT public.is_clinic_member(p_clinic_id) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 120 THEN
    RAISE EXCEPTION 'invalid_name' USING ERRCODE = '22023';
  END IF;
  IF v_mobile ~ '^639\d{9}$' THEN
    v_mobile := '0' || substr(v_mobile, 3);
  END IF;
  IF v_mobile IS NOT NULL AND v_mobile !~ '^09\d{9}$' THEN
    RAISE EXCEPTION 'invalid_mobile' USING ERRCODE = '22023';
  END IF;
  IF p_birth_date IS NOT NULL AND (p_birth_date > CURRENT_DATE OR p_birth_date < DATE '1900-01-01') THEN
    RAISE EXCEPTION 'invalid_birth_date' USING ERRCODE = '22023';
  END IF;

  IF v_mobile IS NOT NULL THEN
    SELECT id INTO v_patient_id FROM public.patients
    WHERE clinic_id = p_clinic_id AND mobile_number = v_mobile AND lower(full_name) = lower(v_name)
    ORDER BY created_at LIMIT 1;
  END IF;
  IF v_patient_id IS NULL THEN
    INSERT INTO public.patients (clinic_id, full_name, birth_date, mobile_number)
    VALUES (p_clinic_id, v_name, p_birth_date, v_mobile)
    RETURNING id INTO v_patient_id;
    INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id)
    VALUES (p_clinic_id, auth.uid(), 'patient.created', 'patients', v_patient_id);
  END IF;

  INSERT INTO public.appointments (
    clinic_id, patient_id, scheduled_at, visit_type, status,
    hmo_provider, branch_name, requested_doctor
  ) VALUES (
    p_clinic_id, v_patient_id, NOW(), 'walk_in', 'scheduled',
    nullif(btrim(coalesce(p_hmo, '')), ''),
    nullif(btrim(coalesce(p_branch, '')), ''),
    nullif(btrim(coalesce(p_doctor, '')), '')
  )
  RETURNING id INTO v_id;

  RETURN public.set_queue_status(v_id, 'waiting');
END;
$$;

REVOKE ALL ON FUNCTION public.add_walk_in(UUID, TEXT, TEXT, DATE, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.add_walk_in(UUID, TEXT, TEXT, DATE, TEXT, TEXT, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. Storage usage: every object in patient-records counts against the quota
-- of the clinic in its first folder. Runs as the table owner so the storage
-- service can update clinics (members cannot: clinics is read-only to them).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.object_clinic_id(p_name TEXT)
RETURNS UUID
LANGUAGE plpgsql IMMUTABLE
AS $$
BEGIN
  RETURN split_part(p_name, '/', 1)::uuid;
EXCEPTION WHEN invalid_text_representation THEN
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.track_record_storage()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_size BIGINT := 0;
  v_new_size BIGINT := 0;
  v_old_clinic UUID;
  v_new_clinic UUID;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.bucket_id = 'patient-records' THEN
    v_old_clinic := public.object_clinic_id(OLD.name);
    v_old_size := coalesce((OLD.metadata->>'size')::BIGINT, 0);
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.bucket_id = 'patient-records' THEN
    v_new_clinic := public.object_clinic_id(NEW.name);
    v_new_size := coalesce((NEW.metadata->>'size')::BIGINT, 0);
  END IF;

  IF v_old_clinic IS NOT NULL AND v_old_clinic IS NOT DISTINCT FROM v_new_clinic THEN
    IF v_new_size <> v_old_size THEN
      UPDATE public.clinics
      SET storage_used_bytes = greatest(storage_used_bytes + v_new_size - v_old_size, 0)
      WHERE id = v_new_clinic;
    END IF;
  ELSE
    IF v_old_clinic IS NOT NULL AND v_old_size <> 0 THEN
      UPDATE public.clinics SET storage_used_bytes = greatest(storage_used_bytes - v_old_size, 0)
      WHERE id = v_old_clinic;
    END IF;
    IF v_new_clinic IS NOT NULL AND v_new_size <> 0 THEN
      UPDATE public.clinics SET storage_used_bytes = storage_used_bytes + v_new_size
      WHERE id = v_new_clinic;
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS track_record_storage ON storage.objects;
CREATE TRIGGER track_record_storage
  AFTER INSERT OR UPDATE OF metadata, name, bucket_id OR DELETE ON storage.objects
  FOR EACH ROW EXECUTE FUNCTION public.track_record_storage();

-- Bucket limits: 100 MB per file; PDFs and common image types only.
UPDATE storage.buckets
SET file_size_limit = 104857600,
    allowed_mime_types = ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
WHERE id = 'patient-records';

-- -----------------------------------------------------------------------------
-- 6. Finalise an upload. The browser uploaded straight to storage with a
-- signed URL; this trusts only what storage recorded (size, mime type), not
-- what the browser claims. Returns 'over_quota' so the app can remove the file.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.finalize_record_upload(
  p_patient_id UUID,
  p_storage_path TEXT,
  p_record_type TEXT,
  p_title TEXT,
  p_appointment_id UUID DEFAULT NULL
)
RETURNS public.medical_records
LANGUAGE plpgsql SECURITY DEFINER VOLATILE
SET search_path = public, storage
AS $$
DECLARE
  v_clinic_id UUID;
  v_size BIGINT;
  v_mime TEXT;
  v_used BIGINT;
  v_quota BIGINT;
  v_title TEXT := btrim(coalesce(p_title, ''));
  v_record public.medical_records;
BEGIN
  SELECT clinic_id INTO v_clinic_id FROM public.patients WHERE id = p_patient_id;
  IF v_clinic_id IS NULL OR NOT public.is_clinic_member(v_clinic_id) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = '22023';
  END IF;
  -- {clinic_id}/{patient_id}/{uuid}.{ext}, nothing else.
  IF p_storage_path !~ ('^' || v_clinic_id::text || '/' || p_patient_id::text
                        || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png|webp)$') THEN
    RAISE EXCEPTION 'invalid_path' USING ERRCODE = '22023';
  END IF;
  IF p_record_type NOT IN ('lab_result', 'imaging', 'prescription', 'medical_cert', 'soap_note') THEN
    RAISE EXCEPTION 'invalid_type' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_title) < 1 OR char_length(v_title) > 160 THEN
    RAISE EXCEPTION 'invalid_title' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.medical_records WHERE storage_path = p_storage_path) THEN
    RAISE EXCEPTION 'already_saved' USING ERRCODE = '22023';
  END IF;

  SELECT (o.metadata->>'size')::BIGINT, o.metadata->>'mimetype' INTO v_size, v_mime
  FROM storage.objects o
  WHERE o.bucket_id = 'patient-records' AND o.name = p_storage_path;
  IF v_size IS NULL THEN
    RAISE EXCEPTION 'upload_missing' USING ERRCODE = '22023';
  END IF;

  -- The trigger already added this file to storage_used_bytes.
  SELECT storage_used_bytes, storage_quota_bytes INTO v_used, v_quota
  FROM public.clinics WHERE id = v_clinic_id FOR UPDATE;
  IF v_used > v_quota THEN
    RAISE EXCEPTION 'over_quota' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.medical_records (
    clinic_id, patient_id, appointment_id, record_type, title,
    storage_path, file_size_bytes, mime_type, uploaded_by
  ) VALUES (
    v_clinic_id, p_patient_id, p_appointment_id, p_record_type, v_title,
    p_storage_path, v_size, v_mime, auth.uid()
  )
  RETURNING * INTO v_record;

  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id)
  VALUES (v_clinic_id, auth.uid(), 'medical_record.uploaded', 'medical_records', v_record.id);

  RETURN v_record;
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_record_upload(UUID, TEXT, TEXT, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.finalize_record_upload(UUID, TEXT, TEXT, TEXT, UUID) TO authenticated;

CREATE UNIQUE INDEX IF NOT EXISTS idx_medical_records_storage_path
  ON public.medical_records(storage_path) WHERE storage_path IS NOT NULL;
