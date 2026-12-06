-- 012: Patients cancel or reschedule their own online booking (every package).
--
-- The confirmation and the day-before reminder carry a link /m/<code>. The
-- code is 16 random characters, stored only as a SHA-256 hash in
-- booking_manage_tokens (RLS on, no policies, no table grants). Every action
-- also asks for the last 4 digits of the mobile number used to book: 5 wrong
-- tries lock the link for 30 minutes.
--
-- theme_config (owner-set on Website settings -> Online booking):
--   patientChanges      false turns self-service off (default on)
--   manageCutoffHours   changes allowed until N hours before the visit, 0-168 (default 2)
-- Only while the visit is still "scheduled", up to 2 reschedules per booking.
-- Rescheduling follows the 010 limits (per-slot capacity, daily caps) under
-- the same per-clinic lock as book_public_appointment().

ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS patient_cancelled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS patient_cancel_reason TEXT CHECK (patient_cancel_reason IS NULL OR char_length(patient_cancel_reason) <= 200),
  ADD COLUMN IF NOT EXISTS patient_rescheduled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS patient_reschedule_count INT NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.booking_manage_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  appointment_id UUID NOT NULL REFERENCES public.appointments(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL CHECK (source IN ('booking', 'reminder')),
  failed_attempts INT NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_manage_tokens_appointment ON public.booking_manage_tokens(appointment_id);
ALTER TABLE public.booking_manage_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.booking_manage_tokens FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.manage_code_hash(p_code TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT encode(sha256(convert_to(coalesce(p_code, ''), 'UTF8')), 'hex');
$$;

-- Issues a new code for an appointment and returns it (the plain code is never stored).
CREATE OR REPLACE FUNCTION public.new_manage_token(p_appointment_id UUID, p_source TEXT)
RETURNS TEXT LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  -- 57 characters: no 0/O, 1/l/I. 16 characters = about 93 bits.
  v_alphabet CONSTANT TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  v_bytes BYTEA;
  v_code TEXT;
  v_clinic UUID;
BEGIN
  SELECT clinic_id INTO v_clinic FROM public.appointments WHERE id = p_appointment_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = '22023'; END IF;
  LOOP
    v_bytes := sha256(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()));
    v_code := '';
    FOR i IN 0..15 LOOP
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 57) + 1, 1);
    END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.booking_manage_tokens WHERE code_hash = public.manage_code_hash(v_code));
  END LOOP;
  INSERT INTO public.booking_manage_tokens (clinic_id, appointment_id, code_hash, source)
  VALUES (v_clinic, p_appointment_id, public.manage_code_hash(v_code), p_source);
  RETURN v_code;
END $$;
REVOKE ALL ON FUNCTION public.new_manage_token(UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.manage_code_hash(TEXT) FROM PUBLIC, anon, authenticated;

-- Right after booking, the public site asks for the patient's link. Only for
-- an online booking made in the last 15 minutes, with the same mobile, once.
CREATE OR REPLACE FUNCTION public.issue_manage_token(p_clinic_id UUID, p_booking_ref TEXT, p_mobile TEXT)
RETURNS TEXT LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_mobile TEXT := regexp_replace(coalesce(p_mobile, ''), '[^0-9]', '', 'g');
  v_appt UUID;
BEGIN
  IF v_mobile ~ '^639\d{9}$' THEN v_mobile := '0' || substr(v_mobile, 3); END IF;
  SELECT a.id INTO v_appt
  FROM public.appointments a JOIN public.patients p ON p.id = a.patient_id
  WHERE a.clinic_id = p_clinic_id AND a.booking_ref = p_booking_ref
    AND a.visit_type = 'online_booking' AND a.status = 'scheduled'
    AND a.created_at > NOW() - INTERVAL '15 minutes'
    AND p.mobile_number = v_mobile
  FOR UPDATE OF a;
  IF v_appt IS NULL OR EXISTS (
    SELECT 1 FROM public.booking_manage_tokens WHERE appointment_id = v_appt AND source = 'booking'
  ) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = '22023';
  END IF;
  RETURN public.new_manage_token(v_appt, 'booking');
END $$;
REVOKE ALL ON FUNCTION public.issue_manage_token(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.issue_manage_token(UUID, TEXT, TEXT) TO anon, authenticated;

-- The reminder job gets a fresh code per reminder (service role only).
CREATE OR REPLACE FUNCTION public.issue_reminder_manage_token(p_appointment_id UUID)
RETURNS TEXT LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.appointments WHERE id = p_appointment_id AND visit_type = 'online_booking' AND status = 'scheduled'
  ) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = '22023';
  END IF;
  RETURN public.new_manage_token(p_appointment_id, 'reminder');
END $$;
REVOKE ALL ON FUNCTION public.issue_reminder_manage_token(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_reminder_manage_token(UUID) TO service_role;

-- Checks a code + last 4 digits. Returns {"appointment_id": ...} or {"error": ...}.
-- Never raises, so the failed-attempt counter is kept.
CREATE OR REPLACE FUNCTION public.manage_verify(p_code TEXT, p_last4 TEXT)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_token public.booking_manage_tokens%ROWTYPE;
  v_mobile TEXT;
BEGIN
  IF coalesce(p_code, '') !~ '^[A-Za-z0-9]{16}$' THEN RETURN jsonb_build_object('error', 'not_found'); END IF;
  SELECT * INTO v_token FROM public.booking_manage_tokens WHERE code_hash = public.manage_code_hash(p_code) FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'not_found'); END IF;
  IF v_token.locked_until IS NOT NULL AND v_token.locked_until > NOW() THEN
    RETURN jsonb_build_object('error', 'locked', 'locked_until', v_token.locked_until);
  END IF;

  SELECT p.mobile_number INTO v_mobile
  FROM public.appointments a JOIN public.patients p ON p.id = a.patient_id
  WHERE a.id = v_token.appointment_id;

  IF coalesce(p_last4, '') !~ '^\d{4}$' OR v_mobile IS NULL OR right(v_mobile, 4) <> p_last4 THEN
    IF v_token.failed_attempts + 1 >= 5 THEN
      UPDATE public.booking_manage_tokens SET failed_attempts = 0, locked_until = NOW() + INTERVAL '30 minutes'
      WHERE id = v_token.id;
      RETURN jsonb_build_object('error', 'locked', 'locked_until', NOW() + INTERVAL '30 minutes');
    END IF;
    UPDATE public.booking_manage_tokens SET failed_attempts = failed_attempts + 1 WHERE id = v_token.id;
    RETURN jsonb_build_object('error', 'wrong_digits', 'attempts_left', 4 - v_token.failed_attempts);
  END IF;

  IF v_token.failed_attempts > 0 OR v_token.locked_until IS NOT NULL THEN
    UPDATE public.booking_manage_tokens SET failed_attempts = 0, locked_until = NULL WHERE id = v_token.id;
  END IF;
  RETURN jsonb_build_object('appointment_id', v_token.appointment_id);
END $$;
REVOKE ALL ON FUNCTION public.manage_verify(TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- Hours before the visit when patient changes close (0-168, default 2).
CREATE OR REPLACE FUNCTION public.manage_cutoff_hours(p_theme JSONB)
RETURNS INT LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN jsonb_typeof(p_theme->'manageCutoffHours') = 'number'
      AND (p_theme->>'manageCutoffHours')::numeric BETWEEN 0 AND 168
      AND (p_theme->>'manageCutoffHours')::numeric = trunc((p_theme->>'manageCutoffHours')::numeric)
    THEN (p_theme->>'manageCutoffHours')::int
    ELSE 2 END;
$$;

-- Why a patient cannot change this visit now, or NULL when they can.
CREATE OR REPLACE FUNCTION public.manage_block_reason(p_appointment_id UUID)
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN c.status <> 'active' THEN 'clinic_unavailable'
    WHEN a.status = 'cancelled' THEN 'cancelled'
    WHEN a.status <> 'scheduled' OR a.scheduled_at <= NOW() THEN 'not_scheduled'
    WHEN c.theme_config->'patientChanges' = 'false'::jsonb THEN 'disabled'
    WHEN a.scheduled_at - make_interval(hours => public.manage_cutoff_hours(c.theme_config)) <= NOW() THEN 'cutoff'
    ELSE NULL END
  FROM public.appointments a JOIN public.clinics c ON c.id = a.clinic_id
  WHERE a.id = p_appointment_id;
$$;
REVOKE ALL ON FUNCTION public.manage_block_reason(UUID) FROM PUBLIC, anon, authenticated;

-- What the manage page shows. No patient name, no medical details.
CREATE OR REPLACE FUNCTION public.get_managed_booking(p_code TEXT, p_last4 TEXT)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_check JSONB := public.manage_verify(p_code, p_last4);
  v_id UUID;
BEGIN
  IF v_check ? 'error' THEN RETURN v_check; END IF;
  v_id := (v_check->>'appointment_id')::uuid;
  RETURN (
    SELECT jsonb_build_object(
      'clinic_id', a.clinic_id,
      'booking_ref', a.booking_ref,
      'scheduled_at', a.scheduled_at,
      'branch_name', a.branch_name,
      'requested_doctor', a.requested_doctor,
      'status', a.status,
      'cancelled_by_patient', a.patient_cancelled_at IS NOT NULL,
      'block_reason', public.manage_block_reason(a.id),
      'cutoff_hours', public.manage_cutoff_hours(c.theme_config),
      'reschedules_left', greatest(2 - a.patient_reschedule_count, 0)
    )
    FROM public.appointments a JOIN public.clinics c ON c.id = a.clinic_id
    WHERE a.id = v_id
  );
END $$;
REVOKE ALL ON FUNCTION public.get_managed_booking(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_managed_booking(TEXT, TEXT) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.cancel_booking_by_patient(p_code TEXT, p_last4 TEXT, p_reason TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_check JSONB := public.manage_verify(p_code, p_last4);
  v_id UUID;
  v_clinic UUID;
  v_block TEXT;
  v_reason TEXT;
BEGIN
  IF v_check ? 'error' THEN RETURN v_check; END IF;
  v_id := (v_check->>'appointment_id')::uuid;
  SELECT clinic_id INTO v_clinic FROM public.appointments WHERE id = v_id FOR UPDATE;
  v_block := public.manage_block_reason(v_id);
  IF v_block IS NOT NULL THEN RETURN jsonb_build_object('error', 'not_allowed', 'reason', v_block); END IF;

  v_reason := nullif(left(btrim(regexp_replace(coalesce(p_reason, ''), '\s+', ' ', 'g')), 200), '');
  UPDATE public.appointments
  SET status = 'cancelled', patient_cancelled_at = NOW(), patient_cancel_reason = v_reason
  WHERE id = v_id;
  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id)
  VALUES (v_clinic, NULL, 'public_booking.cancelled_by_patient', 'appointments', v_id);
  RETURN jsonb_build_object('ok', true);
END $$;
REVOKE ALL ON FUNCTION public.cancel_booking_by_patient(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_booking_by_patient(TEXT, TEXT, TEXT) TO anon, authenticated;

-- Same capacity rules as book_public_appointment() (010), leaving out one
-- appointment (the one being moved). Returns NULL, 'slot_taken' or 'day_full'.
-- Caller must hold the per-clinic booking lock.
CREATE OR REPLACE FUNCTION public.online_slot_problem(
  p_clinic_id UUID, p_at TIMESTAMPTZ, p_branch TEXT, p_doctor TEXT, p_exclude UUID
)
RETURNS TEXT LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_theme JSONB;
  v_per_slot INT;
  v_capacity INT;
  v_taken INT;
  v_day_start TIMESTAMPTZ;
  v_doctor_max INT;
  v_branch_max INT;
BEGIN
  SELECT theme_config INTO v_theme FROM public.clinics WHERE id = p_clinic_id;
  v_per_slot := least(greatest(public.theme_int(v_theme->'slotCapacity', 1), 1), 10);
  v_branch_max := public.theme_int(v_theme->'maxDailyPerBranch', NULL);
  v_day_start := ((p_at AT TIME ZONE 'Asia/Manila')::date)::timestamp AT TIME ZONE 'Asia/Manila';

  IF p_doctor IS NOT NULL THEN
    SELECT count(*) INTO v_taken FROM public.appointments
    WHERE clinic_id = p_clinic_id AND scheduled_at = p_at AND id <> p_exclude
      AND status NOT IN ('cancelled', 'no_show') AND requested_doctor = p_doctor;
    v_capacity := v_per_slot;
  ELSE
    SELECT greatest(count(*), 1)::INT * v_per_slot INTO v_capacity
    FROM jsonb_array_elements(coalesce(v_theme->'doctors', '[]')) d
    WHERE p_branch IS NULL
       OR jsonb_array_length(coalesce(d->'branches', '[]')) = 0
       OR EXISTS (
         SELECT 1 FROM jsonb_array_elements(coalesce(v_theme->'branches', '[]')) b
         WHERE b->>'name' = p_branch AND d->'branches' ? (b->>'id')
       );
    SELECT count(*) INTO v_taken FROM public.appointments
    WHERE clinic_id = p_clinic_id AND scheduled_at = p_at AND id <> p_exclude
      AND status NOT IN ('cancelled', 'no_show')
      AND (p_branch IS NULL OR branch_name IS NULL OR branch_name = p_branch);
  END IF;
  IF v_taken >= v_capacity THEN RETURN 'slot_taken'; END IF;

  IF p_doctor IS NOT NULL THEN
    SELECT public.theme_int(d->'maxDaily', public.theme_int(v_theme->'maxDailyPerDoctor', NULL)) INTO v_doctor_max
    FROM jsonb_array_elements(coalesce(v_theme->'doctors', '[]')) d
    WHERE d->>'name' = p_doctor LIMIT 1;
    IF v_doctor_max IS NOT NULL AND (
      SELECT count(*) FROM public.appointments
      WHERE clinic_id = p_clinic_id AND visit_type = 'online_booking' AND id <> p_exclude
        AND status NOT IN ('cancelled', 'no_show')
        AND scheduled_at >= v_day_start AND scheduled_at < v_day_start + INTERVAL '1 day'
        AND requested_doctor = p_doctor
    ) >= v_doctor_max THEN
      RETURN 'day_full';
    END IF;
  END IF;
  IF v_branch_max IS NOT NULL AND (
    SELECT count(*) FROM public.appointments
    WHERE clinic_id = p_clinic_id AND visit_type = 'online_booking' AND id <> p_exclude
      AND status NOT IN ('cancelled', 'no_show')
      AND scheduled_at >= v_day_start AND scheduled_at < v_day_start + INTERVAL '1 day'
      AND (p_branch IS NULL OR branch_name IS NULL OR branch_name = p_branch)
  ) >= v_branch_max THEN
    RETURN 'day_full';
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.online_slot_problem(UUID, TIMESTAMPTZ, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;

-- Moves the visit to another time with the same doctor and branch.
CREATE OR REPLACE FUNCTION public.reschedule_booking_by_patient(p_code TEXT, p_last4 TEXT, p_new_at TIMESTAMPTZ)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_check JSONB := public.manage_verify(p_code, p_last4);
  v_appt public.appointments%ROWTYPE;
  v_block TEXT;
  v_problem TEXT;
BEGIN
  IF v_check ? 'error' THEN RETURN v_check; END IF;
  SELECT * INTO v_appt FROM public.appointments WHERE id = (v_check->>'appointment_id')::uuid;

  IF p_new_at IS NULL OR p_new_at <= NOW() OR p_new_at > NOW() + INTERVAL '60 days'
     OR extract(epoch FROM p_new_at)::BIGINT % 300 <> 0 OR p_new_at = v_appt.scheduled_at THEN
    RETURN jsonb_build_object('error', 'invalid_slot');
  END IF;

  -- Same lock as book_public_appointment(), so the last place is never double-booked.
  PERFORM pg_advisory_xact_lock(hashtext('booking:' || v_appt.clinic_id::text));
  SELECT * INTO v_appt FROM public.appointments WHERE id = v_appt.id FOR UPDATE;

  v_block := public.manage_block_reason(v_appt.id);
  IF v_block IS NOT NULL THEN RETURN jsonb_build_object('error', 'not_allowed', 'reason', v_block); END IF;
  IF v_appt.patient_reschedule_count >= 2 THEN
    RETURN jsonb_build_object('error', 'not_allowed', 'reason', 'reschedule_limit');
  END IF;

  v_problem := public.online_slot_problem(v_appt.clinic_id, p_new_at, v_appt.branch_name, v_appt.requested_doctor, v_appt.id);
  IF v_problem IS NOT NULL THEN RETURN jsonb_build_object('error', v_problem); END IF;

  UPDATE public.appointments
  SET scheduled_at = p_new_at,
      patient_rescheduled_at = NOW(),
      patient_reschedule_count = patient_reschedule_count + 1,
      reminder_sent_at = NULL -- a new reminder goes out the day before the new date
  WHERE id = v_appt.id;
  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id)
  VALUES (v_appt.clinic_id, NULL, 'public_booking.rescheduled_by_patient', 'appointments', v_appt.id);
  RETURN jsonb_build_object('ok', true, 'scheduled_at', p_new_at);
END $$;
REVOKE ALL ON FUNCTION public.reschedule_booking_by_patient(TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reschedule_booking_by_patient(TEXT, TEXT, TIMESTAMPTZ) TO anon, authenticated;
