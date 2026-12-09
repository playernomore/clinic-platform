-- =============================================================================
-- 017: QR arrival check-in (/checkin) and the lobby poster.
--
--   * A patient scans the lobby QR, types their full name and mobile number,
--     and today's visit at that clinic moves to Waiting with a queue number,
--     exactly as if the front desk had pressed Check in.
--   * No appointment today? If the clinic allows it (theme_config.selfWalkIns,
--     default on), the patient joins the queue as a walk-in. Limits: one
--     self walk-in per mobile per day, 150 per clinic per day.
--   * public_queue_board(): the number now being served and how many are
--     waiting, for the patient's live ticket. Numbers only, no names.
--   * The server calls the check-in functions only after Turnstile and the
--     per-IP throttle; they are granted to anon because the public site has
--     no service-role client in the request path.
-- Idempotent: safe to run twice.
-- =============================================================================

ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS self_checked_in BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_appointments_self_walk_ins
  ON public.appointments(clinic_id, created_at) WHERE visit_type = 'walk_in' AND self_checked_in;

-- Internal: today's queue number for one appointment (no membership check).
CREATE OR REPLACE FUNCTION public.self_check_in_appointment(p_appointment_id UUID, p_action TEXT)
RETURNS public.appointments
LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
DECLARE
  v_appt public.appointments;
  v_today DATE := (NOW() AT TIME ZONE 'Asia/Manila')::date;
BEGIN
  SELECT * INTO v_appt FROM public.appointments WHERE id = p_appointment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = '22023'; END IF;
  IF v_appt.status <> 'scheduled' THEN RETURN v_appt; END IF;

  IF v_appt.queue_number IS NULL THEN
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

  UPDATE public.appointments
  SET status = 'waiting', queue_number = v_appt.queue_number, queue_date = v_appt.queue_date,
      checked_in_at = coalesce(checked_in_at, NOW()), consult_started_at = NULL, self_checked_in = TRUE
  WHERE id = v_appt.id
  RETURNING * INTO v_appt;
  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (v_appt.clinic_id, NULL, p_action, 'appointments', v_appt.id, jsonb_build_object('patient_id', v_appt.patient_id));
  RETURN v_appt;
END $$;
REVOKE ALL ON FUNCTION public.self_check_in_appointment(UUID, TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.normalize_ph_mobile(p_mobile TEXT)
RETURNS TEXT LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  v TEXT := regexp_replace(coalesce(p_mobile, ''), '[^0-9]', '', 'g');
BEGIN
  IF v ~ '^639\d{9}$' THEN v := '0' || substr(v, 3); END IF;
  RETURN CASE WHEN v ~ '^09\d{9}$' THEN v ELSE NULL END;
END $$;

CREATE OR REPLACE FUNCTION public.normalize_person_name(p_name TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT lower(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')));
$$;

-- What the ticket shows: number, branch, and how many are ahead.
CREATE OR REPLACE FUNCTION public.self_check_in_ticket(v_appt public.appointments, p_kind TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'result', p_kind,
    'status', v_appt.status,
    'queue_number', v_appt.queue_number,
    'branch_name', v_appt.branch_name,
    'doctor', v_appt.requested_doctor,
    'ahead', (
      SELECT count(*) FROM public.appointments o
      WHERE o.clinic_id = v_appt.clinic_id AND o.queue_date = v_appt.queue_date
        AND coalesce(o.branch_name, '') = coalesce(v_appt.branch_name, '')
        AND o.status = 'waiting' AND o.queue_number < v_appt.queue_number
    )
  );
$$;
REVOKE ALL ON FUNCTION public.self_check_in_ticket(public.appointments, TEXT) FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Check in for today's visit (or join as a walk-in when p_walk_in is true).
-- Returns {"result": "checked_in" | "already_in" | "walk_in", ...ticket}
-- or {"error": "not_found" | "invalid_input" | "clinic_unavailable" | "walk_ins_off" | "walk_in_limit"}.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.public_check_in(
  p_clinic_id UUID, p_full_name TEXT, p_mobile TEXT, p_branch TEXT DEFAULT NULL, p_walk_in BOOLEAN DEFAULT FALSE
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
DECLARE
  v_clinic public.clinics;
  v_name TEXT := btrim(regexp_replace(coalesce(p_full_name, ''), '\s+', ' ', 'g'));
  v_mobile TEXT := public.normalize_ph_mobile(p_mobile);
  v_branch TEXT := nullif(btrim(coalesce(p_branch, '')), '');
  v_day_start TIMESTAMPTZ := ((NOW() AT TIME ZONE 'Asia/Manila')::date)::timestamp AT TIME ZONE 'Asia/Manila';
  v_appt public.appointments;
  v_patient UUID;
BEGIN
  SELECT * INTO v_clinic FROM public.clinics WHERE id = p_clinic_id;
  IF NOT FOUND OR v_clinic.status <> 'active' THEN RETURN jsonb_build_object('error', 'clinic_unavailable'); END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 120 OR v_mobile IS NULL THEN
    RETURN jsonb_build_object('error', 'invalid_input');
  END IF;
  IF v_branch IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(coalesce(v_clinic.theme_config->'branches', '[]')) b WHERE b->>'name' = v_branch
  ) THEN
    v_branch := NULL;
  END IF;

  -- Today's visit for this person (name + mobile), the earliest still open.
  SELECT a.* INTO v_appt
  FROM public.appointments a JOIN public.patients p ON p.id = a.patient_id
  WHERE a.clinic_id = p_clinic_id
    AND a.scheduled_at >= v_day_start AND a.scheduled_at < v_day_start + INTERVAL '1 day'
    AND a.status IN ('scheduled', 'waiting', 'in_consult')
    AND p.mobile_number = v_mobile
    AND public.normalize_person_name(p.full_name) = public.normalize_person_name(v_name)
  ORDER BY (a.status = 'scheduled') DESC, a.scheduled_at
  LIMIT 1;

  IF FOUND THEN
    IF v_appt.status <> 'scheduled' THEN
      RETURN public.self_check_in_ticket(v_appt, 'already_in');
    END IF;
    v_appt := public.self_check_in_appointment(v_appt.id, 'queue.self_check_in');
    RETURN public.self_check_in_ticket(v_appt, 'checked_in');
  END IF;

  IF NOT coalesce(p_walk_in, FALSE) THEN RETURN jsonb_build_object('error', 'not_found'); END IF;
  IF v_clinic.theme_config->'selfWalkIns' = 'false'::jsonb THEN RETURN jsonb_build_object('error', 'walk_ins_off'); END IF;

  PERFORM pg_advisory_xact_lock(hashtext('self_walk_in:' || p_clinic_id::text));
  IF (
    SELECT count(*) FROM public.appointments a
    WHERE a.clinic_id = p_clinic_id AND a.visit_type = 'walk_in' AND a.self_checked_in AND a.created_at >= v_day_start
  ) >= 150 OR EXISTS (
    SELECT 1 FROM public.appointments a JOIN public.patients p ON p.id = a.patient_id
    WHERE a.clinic_id = p_clinic_id AND a.visit_type = 'walk_in' AND a.self_checked_in AND a.created_at >= v_day_start
      AND p.mobile_number = v_mobile
  ) THEN
    RETURN jsonb_build_object('error', 'walk_in_limit');
  END IF;

  SELECT id INTO v_patient FROM public.patients
  WHERE clinic_id = p_clinic_id AND mobile_number = v_mobile
    AND public.normalize_person_name(full_name) = public.normalize_person_name(v_name)
  ORDER BY created_at LIMIT 1;
  IF v_patient IS NULL THEN
    INSERT INTO public.patients (clinic_id, full_name, mobile_number)
    VALUES (p_clinic_id, v_name, v_mobile)
    RETURNING id INTO v_patient;
    INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
    VALUES (p_clinic_id, NULL, 'patient.created', 'patients', v_patient, jsonb_build_object('via', 'self_check_in'));
  END IF;

  INSERT INTO public.appointments (clinic_id, patient_id, scheduled_at, visit_type, status, branch_name)
  VALUES (p_clinic_id, v_patient, NOW(), 'walk_in', 'scheduled', v_branch)
  RETURNING * INTO v_appt;
  v_appt := public.self_check_in_appointment(v_appt.id, 'queue.self_walk_in');
  RETURN public.self_check_in_ticket(v_appt, 'walk_in');
END $$;
REVOKE ALL ON FUNCTION public.public_check_in(UUID, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_check_in(UUID, TEXT, TEXT, TEXT, BOOLEAN) TO anon, authenticated;

-- Live ticket: the latest number called in to consult and how many wait. Numbers only.
CREATE OR REPLACE FUNCTION public.public_queue_board(p_clinic_id UUID, p_branch TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'now_serving', (
      SELECT queue_number FROM public.appointments
      WHERE clinic_id = p_clinic_id AND queue_date = (NOW() AT TIME ZONE 'Asia/Manila')::date
        AND coalesce(branch_name, '') = coalesce(nullif(btrim(coalesce(p_branch, '')), ''), '')
        AND status = 'in_consult'
      ORDER BY consult_started_at DESC NULLS LAST LIMIT 1
    ),
    'waiting', (
      SELECT count(*) FROM public.appointments
      WHERE clinic_id = p_clinic_id AND queue_date = (NOW() AT TIME ZONE 'Asia/Manila')::date
        AND coalesce(branch_name, '') = coalesce(nullif(btrim(coalesce(p_branch, '')), ''), '')
        AND status = 'waiting'
    )
  )
  FROM public.clinics WHERE id = p_clinic_id AND status = 'active';
$$;
REVOKE ALL ON FUNCTION public.public_queue_board(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_queue_board(UUID, TEXT) TO anon, authenticated;
