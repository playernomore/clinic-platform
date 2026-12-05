-- =============================================================================
-- 002_public_booking.sql — Public clinic website online booking (Sprint 2)
--
-- Anonymous visitors never touch the tables directly (RLS still blocks anon).
-- Two SECURITY DEFINER RPCs form the whole public booking surface:
--   get_booked_slots()        -> taken times for a day (no patient data)
--   book_public_appointment() -> validated insert of patient + appointment,
--                                plus an RA 10173 consent entry in audit_logs
-- =============================================================================

ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS branch_name TEXT,
  ADD COLUMN IF NOT EXISTS requested_doctor TEXT,
  ADD COLUMN IF NOT EXISTS booking_ref TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_booking_ref
  ON public.appointments(clinic_id, booking_ref)
  WHERE booking_ref IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_patients_clinic_mobile
  ON public.patients(clinic_id, mobile_number);

-- -----------------------------------------------------------------------------
-- Taken slots for one Manila calendar day. Returns times and the requested
-- doctor's public display name only; never patient ids, names or numbers.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_booked_slots(
  p_clinic_id UUID,
  p_date DATE,
  p_branch TEXT DEFAULT NULL
)
RETURNS TABLE (scheduled_at TIMESTAMPTZ, requested_doctor TEXT)
LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = public
AS $$
  SELECT a.scheduled_at, a.requested_doctor
  FROM public.appointments a
  WHERE a.clinic_id = p_clinic_id
    AND a.status NOT IN ('cancelled', 'no_show')
    AND a.scheduled_at >= (p_date::timestamp AT TIME ZONE 'Asia/Manila')
    AND a.scheduled_at <  ((p_date + 1)::timestamp AT TIME ZONE 'Asia/Manila')
    AND (p_branch IS NULL OR a.branch_name IS NULL OR a.branch_name = p_branch);
$$;

REVOKE ALL ON FUNCTION public.get_booked_slots(UUID, DATE, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_booked_slots(UUID, DATE, TEXT) TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- Public booking. Re-validates everything server-side because anyone can call
-- this RPC directly with the anon key.
-- Returns only the booking reference.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.book_public_appointment(
  p_clinic_id UUID,
  p_full_name TEXT,
  p_mobile TEXT,
  p_scheduled_at TIMESTAMPTZ,
  p_consent BOOLEAN,
  p_birth_date DATE DEFAULT NULL,
  p_branch TEXT DEFAULT NULL,
  p_doctor TEXT DEFAULT NULL,
  p_hmo TEXT DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER VOLATILE
SET search_path = public
AS $$
DECLARE
  v_theme JSONB;
  v_name TEXT := btrim(regexp_replace(coalesce(p_full_name, ''), '\s+', ' ', 'g'));
  v_mobile TEXT := regexp_replace(coalesce(p_mobile, ''), '[^0-9]', '', 'g');
  v_branch TEXT := nullif(btrim(coalesce(p_branch, '')), '');
  v_doctor TEXT := nullif(btrim(coalesce(p_doctor, '')), '');
  v_hmo TEXT := nullif(btrim(coalesce(p_hmo, '')), '');
  v_capacity INT;
  v_taken INT;
  v_patient_id UUID;
  v_appointment_id UUID;
  v_ref TEXT;
BEGIN
  IF p_consent IS NOT TRUE THEN
    RAISE EXCEPTION 'consent_required' USING ERRCODE = '22023';
  END IF;

  SELECT theme_config INTO v_theme FROM public.clinics WHERE id = p_clinic_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'clinic_not_found' USING ERRCODE = '22023';
  END IF;

  -- Normalise PH mobile numbers to 09XXXXXXXXX.
  IF v_mobile ~ '^639\d{9}$' THEN
    v_mobile := '0' || substr(v_mobile, 3);
  END IF;
  IF v_mobile !~ '^09\d{9}$' THEN
    RAISE EXCEPTION 'invalid_mobile' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 120 THEN
    RAISE EXCEPTION 'invalid_name' USING ERRCODE = '22023';
  END IF;
  IF p_birth_date IS NOT NULL AND (p_birth_date > CURRENT_DATE OR p_birth_date < DATE '1900-01-01') THEN
    RAISE EXCEPTION 'invalid_birth_date' USING ERRCODE = '22023';
  END IF;

  -- Slot must be in the future, within 60 days, on a 5-minute boundary.
  IF p_scheduled_at <= NOW() OR p_scheduled_at > NOW() + INTERVAL '60 days'
     OR extract(epoch FROM p_scheduled_at)::BIGINT % 300 <> 0 THEN
    RAISE EXCEPTION 'invalid_slot' USING ERRCODE = '22023';
  END IF;

  -- Branch, doctor and HMO must exist in the clinic's published theme_config.
  IF v_branch IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(coalesce(v_theme->'branches', '[]')) b
    WHERE b->>'name' = v_branch
  ) THEN
    RAISE EXCEPTION 'invalid_branch' USING ERRCODE = '22023';
  END IF;
  IF v_doctor IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(coalesce(v_theme->'doctors', '[]')) d
    WHERE d->>'name' = v_doctor
  ) THEN
    RAISE EXCEPTION 'invalid_doctor' USING ERRCODE = '22023';
  END IF;
  IF v_hmo IS NOT NULL AND NOT coalesce(v_theme->'hmos', '[]') ? v_hmo THEN
    RAISE EXCEPTION 'invalid_hmo' USING ERRCODE = '22023';
  END IF;

  -- Serialise bookings per clinic so two visitors cannot take the last spot.
  PERFORM pg_advisory_xact_lock(hashtext('booking:' || p_clinic_id::text));

  -- Capacity: one patient per doctor per slot. "Any doctor" bookings use the
  -- number of doctors who work at the branch (at least 1).
  IF v_doctor IS NOT NULL THEN
    SELECT count(*) INTO v_taken FROM public.appointments
    WHERE clinic_id = p_clinic_id AND scheduled_at = p_scheduled_at
      AND status NOT IN ('cancelled', 'no_show')
      AND requested_doctor = v_doctor;
    v_capacity := 1;
  ELSE
    SELECT greatest(count(*), 1)::INT INTO v_capacity
    FROM jsonb_array_elements(coalesce(v_theme->'doctors', '[]')) d
    WHERE v_branch IS NULL
       OR jsonb_array_length(coalesce(d->'branches', '[]')) = 0
       OR EXISTS (
         SELECT 1 FROM jsonb_array_elements(coalesce(v_theme->'branches', '[]')) b
         WHERE b->>'name' = v_branch AND d->'branches' ? (b->>'id')
       );
    SELECT count(*) INTO v_taken FROM public.appointments
    WHERE clinic_id = p_clinic_id AND scheduled_at = p_scheduled_at
      AND status NOT IN ('cancelled', 'no_show')
      AND (v_branch IS NULL OR branch_name IS NULL OR branch_name = v_branch);
  END IF;
  IF v_taken >= v_capacity THEN
    RAISE EXCEPTION 'slot_taken' USING ERRCODE = '22023';
  END IF;

  -- Abuse guard: at most 3 upcoming online bookings per mobile number per clinic.
  IF (
    SELECT count(*) FROM public.appointments a
    JOIN public.patients p ON p.id = a.patient_id
    WHERE a.clinic_id = p_clinic_id AND p.mobile_number = v_mobile
      AND a.visit_type = 'online_booking' AND a.status = 'scheduled'
      AND a.scheduled_at > NOW()
  ) >= 3 THEN
    RAISE EXCEPTION 'too_many_bookings' USING ERRCODE = '22023';
  END IF;

  -- Re-use the patient chart when name + mobile match; never overwrite it.
  SELECT id INTO v_patient_id FROM public.patients
  WHERE clinic_id = p_clinic_id AND mobile_number = v_mobile AND lower(full_name) = lower(v_name)
  ORDER BY created_at LIMIT 1;

  IF v_patient_id IS NULL THEN
    INSERT INTO public.patients (clinic_id, full_name, birth_date, mobile_number)
    VALUES (p_clinic_id, v_name, p_birth_date, v_mobile)
    RETURNING id INTO v_patient_id;
  END IF;

  LOOP
    v_ref := 'BK-' || upper(substr(md5(gen_random_uuid()::text), 1, 6));
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.appointments WHERE clinic_id = p_clinic_id AND booking_ref = v_ref
    );
  END LOOP;

  INSERT INTO public.appointments (
    clinic_id, patient_id, scheduled_at, visit_type, status,
    hmo_provider, branch_name, requested_doctor, booking_ref
  ) VALUES (
    p_clinic_id, v_patient_id, p_scheduled_at, 'online_booking', 'scheduled',
    v_hmo, v_branch, v_doctor, v_ref
  )
  RETURNING id INTO v_appointment_id;

  -- RA 10173: record that the data subject consented, and what was created.
  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id)
  VALUES
    (p_clinic_id, NULL, 'public_booking.consent_given', 'patients', v_patient_id),
    (p_clinic_id, NULL, 'public_booking.created', 'appointments', v_appointment_id);

  RETURN v_ref;
END;
$$;

REVOKE ALL ON FUNCTION public.book_public_appointment(UUID, TEXT, TEXT, TIMESTAMPTZ, BOOLEAN, DATE, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.book_public_appointment(UUID, TEXT, TEXT, TIMESTAMPTZ, BOOLEAN, DATE, TEXT, TEXT, TEXT) TO anon, authenticated;
