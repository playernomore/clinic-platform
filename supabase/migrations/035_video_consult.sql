-- =============================================================================
-- 035: Online video consultation (Jefferson, 2026-12-12).
--
--   * Included in Package B and C; Package A buys addon_video_consult
--     (PHP 490/mo), which sets clinics.has_video_consult.
--   * clinic_video_settings: on/off, the consult fee, how long a paid patient
--     waits before the clinic must refund, and the clinic's OWN PayMongo keys
--     (AES-GCM sealed by the app, never readable by clinic users). Patients
--     pay the clinic directly; VELTY never holds patient money.
--   * doctor_presence: Online / Busy / Offline per doctor. The browser sends a
--     heartbeat every 30 seconds; a doctor with no heartbeat for 90 seconds
--     counts as offline (video_presence_fresh()).
--   * video_consults: one row per video visit. On-demand visits start as
--     pending_payment; PayMongo's confirmation (webhook or read-back) turns
--     them into a paid, checked-in teleconsult appointment in the live queue.
--     Scheduled teleconsults get a row when the doctor opens a video room.
--     The patient's link holds a random token; only its SHA-256 is stored.
--   * Nothing is recorded: rooms are created with recording off and closed
--     when the call ends. Only consent, payment and call times are kept.
--   * RA 10173 / DOH-NPC JMC 2020-0001: consent version and time are stored
--     per visit and logged in audit_logs; doctors need a PRC number to go online.
--   Clinic members read their clinic's presence and video visits. Every write
--   goes through the functions below. Idempotent: safe to run twice.
-- =============================================================================

ALTER TABLE public.clinics
  ADD COLUMN IF NOT EXISTS has_video_consult BOOLEAN NOT NULL DEFAULT FALSE;

INSERT INTO public.upgrade_catalog (code, name, billing_type, price_php, sort_order) VALUES
  ('addon_video_consult', 'Online Video Consultation', 'recurring', 490, 100)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name, billing_type = EXCLUDED.billing_type,
  price_php = EXCLUDED.price_php, sort_order = EXCLUDED.sort_order;

-- Package B/C, or the add-on on Package A. Mirrors hasVideoConsult() in lib/plans.ts.
CREATE OR REPLACE FUNCTION public.clinic_has_video_consult(target_clinic_id UUID)
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.clinics
    WHERE id = target_clinic_id AND (has_video_consult OR plan_tier IN ('B', 'C'))
  );
$$;

-- A heartbeat in the last 90 seconds. Mirrors PRESENCE_STALE_MS in lib/video/rules.ts.
CREATE OR REPLACE FUNCTION public.video_presence_fresh(p_last_seen TIMESTAMPTZ)
RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
  SELECT p_last_seen > NOW() - INTERVAL '90 seconds';
$$;

-- -----------------------------------------------------------------------------
-- 1. Tables
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.clinic_video_settings (
  clinic_id UUID PRIMARY KEY REFERENCES public.clinics(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  fee_php NUMERIC(10,2) NOT NULL DEFAULT 500 CHECK (fee_php BETWEEN 100 AND 20000),
  accept_minutes INT NOT NULL DEFAULT 15 CHECK (accept_minutes BETWEEN 5 AND 60),
  paymongo_secret_enc TEXT CHECK (char_length(paymongo_secret_enc) <= 1000),
  paymongo_key_hint TEXT CHECK (char_length(paymongo_key_hint) <= 20),
  paymongo_live BOOLEAN,
  paymongo_webhook_id TEXT CHECK (char_length(paymongo_webhook_id) <= 100),
  paymongo_webhook_secret_enc TEXT CHECK (char_length(paymongo_webhook_secret_enc) <= 1000),
  paymongo_connected_at TIMESTAMPTZ,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT clinic_video_settings_paymongo_check CHECK (NOT enabled OR paymongo_secret_enc IS NOT NULL)
);
ALTER TABLE public.clinic_video_settings ENABLE ROW LEVEL SECURITY;
-- No policies: the server (service role) reads and writes, after checking the owner.
REVOKE ALL ON public.clinic_video_settings FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.doctor_presence (
  member_id UUID PRIMARY KEY REFERENCES public.clinic_members(id) ON DELETE CASCADE,
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'offline' CHECK (status IN ('online', 'busy', 'offline')),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_doctor_presence_clinic ON public.doctor_presence(clinic_id, status);
ALTER TABLE public.doctor_presence ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members read doctor presence" ON public.doctor_presence;
CREATE POLICY "Members read doctor presence" ON public.doctor_presence
  FOR SELECT TO authenticated USING (public.is_clinic_member(clinic_id));
REVOKE INSERT, UPDATE, DELETE ON public.doctor_presence FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.video_consults (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  member_id UUID REFERENCES public.clinic_members(id) ON DELETE SET NULL,
  source TEXT NOT NULL CHECK (source IN ('on_demand', 'scheduled')),
  status TEXT NOT NULL CHECK (status IN (
    'pending_payment', 'waiting', 'in_call', 'completed', 'expired', 'cancelled', 'refund_due', 'refunded')),
  full_name TEXT NOT NULL CHECK (char_length(full_name) BETWEEN 2 AND 120),
  mobile TEXT CHECK (mobile ~ '^09\d{9}$'),
  birth_date DATE CHECK (birth_date IS NULL OR birth_date BETWEEN DATE '1900-01-01' AND DATE '2100-01-01'),
  reason TEXT CHECK (char_length(reason) <= 300),
  consent_version TEXT CHECK (char_length(consent_version) <= 40),
  consent_at TIMESTAMPTZ,
  fee_php NUMERIC(10,2) CHECK (fee_php >= 0),
  patient_id UUID REFERENCES public.patients(id) ON DELETE SET NULL,
  appointment_id UUID UNIQUE REFERENCES public.appointments(id) ON DELETE SET NULL,
  join_hash TEXT NOT NULL UNIQUE CHECK (join_hash ~ '^[0-9a-f]{64}$'),
  paymongo_session_id TEXT UNIQUE CHECK (char_length(paymongo_session_id) <= 100),
  paymongo_payment_id TEXT CHECK (char_length(paymongo_payment_id) <= 100),
  payment_livemode BOOLEAN,
  paid_at TIMESTAMPTZ,
  meeting_id TEXT CHECK (char_length(meeting_id) <= 100),
  waiting_since TIMESTAMPTZ,
  call_started_at TIMESTAMPTZ,
  call_ended_at TIMESTAMPTZ,
  refund_reason TEXT CHECK (char_length(refund_reason) <= 200),
  refund_id TEXT CHECK (char_length(refund_id) <= 100),
  refunded_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT video_consults_consent_check CHECK (source <> 'on_demand' OR consent_at IS NOT NULL),
  CONSTRAINT video_consults_paid_check CHECK (status NOT IN ('refund_due', 'refunded') OR paid_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_video_consults_clinic ON public.video_consults(clinic_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_video_consults_member ON public.video_consults(member_id, status);
ALTER TABLE public.video_consults ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members read video consults" ON public.video_consults;
CREATE POLICY "Members read video consults" ON public.video_consults
  FOR SELECT TO authenticated USING (public.is_clinic_member(clinic_id));
REVOKE INSERT, UPDATE, DELETE ON public.video_consults FROM anon, authenticated;

-- Live updates for the staff Video page.
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.video_consults;
EXCEPTION WHEN duplicate_object OR undefined_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.doctor_presence;
EXCEPTION WHEN duplicate_object OR undefined_object THEN NULL; END $$;

-- -----------------------------------------------------------------------------
-- 2. Housekeeping: unpaid requests expire after their window; paid patients
--    nobody accepted in time become "refund due". Called before reads.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.video_consult_sweep(p_clinic_id UUID)
RETURNS INT LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
DECLARE
  v_count INT := 0;
  v_row RECORD;
BEGIN
  UPDATE public.video_consults SET status = 'expired'
  WHERE clinic_id = p_clinic_id AND status = 'pending_payment' AND expires_at < NOW();

  FOR v_row IN
    SELECT v.id, v.appointment_id FROM public.video_consults v
    JOIN public.clinic_video_settings s ON s.clinic_id = v.clinic_id
    WHERE v.clinic_id = p_clinic_id AND v.source = 'on_demand' AND v.status = 'waiting'
      AND v.waiting_since < NOW() - make_interval(mins => s.accept_minutes)
    FOR UPDATE OF v SKIP LOCKED
  LOOP
    UPDATE public.video_consults SET status = 'refund_due', refund_reason = 'not_accepted_in_time' WHERE id = v_row.id;
    UPDATE public.appointments SET status = 'cancelled'
    WHERE id = v_row.appointment_id AND status IN ('scheduled', 'waiting');
    INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
    VALUES (p_clinic_id, NULL, 'video.not_accepted', 'video_consults', v_row.id, '{}'::jsonb);
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.video_consult_sweep(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.video_consult_sweep(UUID) TO service_role;

-- -----------------------------------------------------------------------------
-- 3. Doctors: Online / Busy / Offline (and the 30-second heartbeat)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_doctor_presence(p_clinic_id UUID, p_status TEXT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
DECLARE
  v_member public.clinic_members;
  v_prev public.doctor_presence;
  v_enabled BOOLEAN;
  v_status TEXT := p_status;
BEGIN
  IF p_status NOT IN ('online', 'busy', 'offline') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_member FROM public.clinic_members
  WHERE clinic_id = p_clinic_id AND user_id = auth.uid() AND is_active AND role IN ('owner', 'doctor');
  IF NOT FOUND THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;

  IF p_status <> 'offline' THEN
    IF NOT public.clinic_has_video_consult(p_clinic_id) THEN
      RAISE EXCEPTION 'addon_required' USING ERRCODE = '22023';
    END IF;
    SELECT enabled INTO v_enabled FROM public.clinic_video_settings WHERE clinic_id = p_clinic_id;
    IF NOT coalesce(v_enabled, FALSE) THEN RAISE EXCEPTION 'not_enabled' USING ERRCODE = '22023'; END IF;
    IF coalesce(btrim(v_member.prc_number), '') = '' THEN
      RAISE EXCEPTION 'prc_required' USING ERRCODE = '22023';
    END IF;
  END IF;

  SELECT * INTO v_prev FROM public.doctor_presence WHERE member_id = v_member.id;
  -- The heartbeat says "online"; a doctor in a call stays Busy until it ends.
  IF p_status = 'online' AND EXISTS (
    SELECT 1 FROM public.video_consults WHERE member_id = v_member.id AND status = 'in_call'
  ) THEN
    v_status := 'busy';
  END IF;
  INSERT INTO public.doctor_presence AS p (member_id, clinic_id, status, last_seen_at, updated_at)
  VALUES (v_member.id, p_clinic_id, v_status, NOW(), NOW())
  ON CONFLICT (member_id) DO UPDATE SET
    status = EXCLUDED.status,
    last_seen_at = NOW(),
    updated_at = CASE WHEN p.status = EXCLUDED.status THEN p.updated_at ELSE NOW() END;

  -- Log changes, not heartbeats (a stale "online" coming back counts as a change).
  IF v_prev.member_id IS NULL OR v_prev.status <> v_status
     OR (v_status <> 'offline' AND NOT public.video_presence_fresh(v_prev.last_seen_at)) THEN
    INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
    VALUES (p_clinic_id, auth.uid(), 'video.presence_' || v_status, 'clinic_members', v_member.id, '{}'::jsonb);
  END IF;
  RETURN v_status;
END;
$$;
REVOKE ALL ON FUNCTION public.set_doctor_presence(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_doctor_presence(UUID, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. Public: who is online now at this clinic. Names, specialty and PRC
--    number only (patients must be able to identify the doctor); nothing
--    about patients except how many are waiting.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.public_video_doctors(p_slug TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public AS $$
DECLARE
  v_clinic public.clinics;
  v_settings public.clinic_video_settings;
BEGIN
  SELECT * INTO v_clinic FROM public.clinics WHERE slug = lower(p_slug);
  IF NOT FOUND THEN RETURN jsonb_build_object('available', FALSE); END IF;
  SELECT * INTO v_settings FROM public.clinic_video_settings WHERE clinic_id = v_clinic.id;
  IF NOT FOUND OR NOT v_settings.enabled OR v_settings.paymongo_secret_enc IS NULL
     OR NOT public.clinic_has_video_consult(v_clinic.id)
     OR v_clinic.status = 'suspended'
     OR (v_clinic.status = 'trial' AND v_clinic.trial_ends_at < NOW()) THEN
    RETURN jsonb_build_object('available', FALSE);
  END IF;

  RETURN jsonb_build_object(
    'available', TRUE,
    'fee_php', v_settings.fee_php,
    'accept_minutes', v_settings.accept_minutes,
    'doctors', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'member_id', m.id,
        'name', coalesce(nullif(btrim(m.display_name), ''), 'Doctor'),
        'specialty', m.specialty,
        'prc_number', m.prc_number,
        'status', p.status,
        'waiting', (SELECT count(*) FROM public.video_consults v
                    WHERE v.member_id = m.id AND v.status IN ('waiting', 'in_call'))
      ) ORDER BY (p.status = 'online') DESC, m.display_name)
      FROM public.doctor_presence p
      JOIN public.clinic_members m ON m.id = p.member_id
      WHERE p.clinic_id = v_clinic.id AND p.status <> 'offline'
        AND public.video_presence_fresh(p.last_seen_at)
        AND m.is_active AND m.role IN ('owner', 'doctor')
        AND coalesce(btrim(m.prc_number), '') <> ''
    ), '[]'::jsonb)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.public_video_doctors(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_video_doctors(TEXT) TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. Server (service role): a patient asks for a doctor, then pays.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.video_consult_request(
  p_clinic_id UUID,
  p_member_id UUID,
  p_full_name TEXT,
  p_mobile TEXT,
  p_birth_date DATE,
  p_reason TEXT,
  p_consent_version TEXT,
  p_join_hash TEXT
) RETURNS public.video_consults
LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
DECLARE
  v_settings public.clinic_video_settings;
  v_member public.clinic_members;
  v_presence public.doctor_presence;
  v_name TEXT := btrim(regexp_replace(coalesce(p_full_name, ''), '\s+', ' ', 'g'));
  v_row public.video_consults;
BEGIN
  SELECT * INTO v_settings FROM public.clinic_video_settings WHERE clinic_id = p_clinic_id;
  IF NOT FOUND OR NOT v_settings.enabled OR NOT public.clinic_has_video_consult(p_clinic_id) THEN
    RAISE EXCEPTION 'not_available' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.clinics WHERE id = p_clinic_id AND status = 'suspended') THEN
    RAISE EXCEPTION 'not_available' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_member FROM public.clinic_members
  WHERE id = p_member_id AND clinic_id = p_clinic_id AND is_active AND role IN ('owner', 'doctor');
  SELECT * INTO v_presence FROM public.doctor_presence WHERE member_id = p_member_id;
  IF v_member.id IS NULL OR v_presence.member_id IS NULL OR v_presence.status = 'offline'
     OR NOT public.video_presence_fresh(v_presence.last_seen_at) THEN
    RAISE EXCEPTION 'doctor_offline' USING ERRCODE = '22023';
  END IF;
  IF coalesce(btrim(p_consent_version), '') = '' THEN
    RAISE EXCEPTION 'consent_required' USING ERRCODE = '22023';
  END IF;
  IF p_mobile IS NULL OR p_mobile !~ '^09\d{9}$' THEN RAISE EXCEPTION 'invalid_mobile' USING ERRCODE = '22023'; END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 120 THEN RAISE EXCEPTION 'invalid_name' USING ERRCODE = '22023'; END IF;

  -- Abuse guard: two open video requests per mobile number per clinic.
  IF (SELECT count(*) FROM public.video_consults
      WHERE clinic_id = p_clinic_id AND mobile = p_mobile
        AND status IN ('pending_payment', 'waiting', 'in_call')
        AND (status <> 'pending_payment' OR expires_at > NOW())) >= 2 THEN
    RAISE EXCEPTION 'too_many_requests' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.video_consults (
    clinic_id, member_id, source, status, full_name, mobile, birth_date, reason,
    consent_version, consent_at, fee_php, join_hash, expires_at
  ) VALUES (
    p_clinic_id, p_member_id, 'on_demand', 'pending_payment', v_name, p_mobile, p_birth_date,
    nullif(btrim(coalesce(p_reason, '')), ''), p_consent_version, NOW(), v_settings.fee_php, p_join_hash,
    NOW() + INTERVAL '30 minutes'
  ) RETURNING * INTO v_row;

  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (p_clinic_id, NULL, 'video.consent_given', 'video_consults', v_row.id,
          jsonb_build_object('consent_version', p_consent_version));
  RETURN v_row;
END;
$$;
REVOKE ALL ON FUNCTION public.video_consult_request(UUID, UUID, TEXT, TEXT, DATE, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.video_consult_request(UUID, UUID, TEXT, TEXT, DATE, TEXT, TEXT, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.video_consult_set_session(p_id UUID, p_session_id TEXT)
RETURNS VOID LANGUAGE sql SECURITY DEFINER VOLATILE SET search_path = public AS $$
  UPDATE public.video_consults SET paymongo_session_id = p_session_id
  WHERE id = p_id AND status = 'pending_payment' AND paymongo_session_id IS NULL;
$$;
REVOKE ALL ON FUNCTION public.video_consult_set_session(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.video_consult_set_session(UUID, TEXT) TO service_role;

-- PayMongo confirmed the payment: chart + checked-in teleconsult visit in the
-- live queue. Idempotent (webhook and read-back can both arrive).
CREATE OR REPLACE FUNCTION public.video_consult_mark_paid(
  p_id UUID,
  p_payment_id TEXT,
  p_amount_php NUMERIC,
  p_livemode BOOLEAN
) RETURNS public.video_consults
LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
DECLARE
  v_row public.video_consults;
  v_member public.clinic_members;
  v_patient_id UUID;
  v_appt_id UUID;
  v_today DATE := (NOW() AT TIME ZONE 'Asia/Manila')::date;
  v_queue INT;
  v_ref TEXT;
  v_suspended BOOLEAN;
BEGIN
  SELECT * INTO v_row FROM public.video_consults WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = '22023'; END IF;
  IF v_row.paid_at IS NOT NULL THEN RETURN v_row; END IF;
  IF v_row.source <> 'on_demand' OR v_row.status NOT IN ('pending_payment', 'expired') THEN
    RAISE EXCEPTION 'invalid_state' USING ERRCODE = '22023';
  END IF;
  IF p_amount_php IS NULL OR p_amount_php < v_row.fee_php THEN
    RAISE EXCEPTION 'amount_mismatch' USING ERRCODE = '22023';
  END IF;

  SELECT status = 'suspended' INTO v_suspended FROM public.clinics WHERE id = v_row.clinic_id;
  SELECT * INTO v_member FROM public.clinic_members WHERE id = v_row.member_id;

  -- Paid but the clinic was paused (or the doctor removed) meanwhile: owe a refund.
  IF v_suspended OR v_member.id IS NULL OR NOT v_member.is_active THEN
    UPDATE public.video_consults SET
      status = 'refund_due', refund_reason = 'clinic_unavailable', paid_at = NOW(),
      paymongo_payment_id = p_payment_id, payment_livemode = p_livemode
    WHERE id = p_id RETURNING * INTO v_row;
    INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
    VALUES (v_row.clinic_id, NULL, 'video.paid', 'video_consults', v_row.id,
            jsonb_build_object('amount_php', p_amount_php, 'refund_due', TRUE));
    RETURN v_row;
  END IF;

  -- Re-use the chart when name + mobile match (same rule as online booking).
  SELECT id INTO v_patient_id FROM public.patients
  WHERE clinic_id = v_row.clinic_id AND mobile_number = v_row.mobile AND lower(full_name) = lower(v_row.full_name)
  ORDER BY created_at LIMIT 1;
  IF v_patient_id IS NULL THEN
    INSERT INTO public.patients (clinic_id, full_name, birth_date, mobile_number)
    VALUES (v_row.clinic_id, v_row.full_name, v_row.birth_date, v_row.mobile)
    RETURNING id INTO v_patient_id;
  END IF;

  LOOP
    v_ref := 'VC-' || upper(substr(md5(gen_random_uuid()::text), 1, 6));
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.appointments WHERE clinic_id = v_row.clinic_id AND booking_ref = v_ref);
  END LOOP;

  -- Queue number: same numbering as set_queue_status() (no branch for video).
  PERFORM pg_advisory_xact_lock(hashtext('queue:' || v_row.clinic_id::text || '::' || v_today::text));
  SELECT coalesce(max(queue_number), 0) + 1 INTO v_queue FROM public.appointments
  WHERE clinic_id = v_row.clinic_id AND coalesce(branch_name, '') = '' AND queue_date = v_today;

  INSERT INTO public.appointments (
    clinic_id, patient_id, doctor_id, scheduled_at, visit_type, status, queue_number, queue_date,
    checked_in_at, requested_doctor, booking_ref, consult_type, is_paid, fee_php
  ) VALUES (
    v_row.clinic_id, v_patient_id, v_row.member_id, NOW(), 'online_booking', 'waiting', v_queue, v_today,
    NOW(), coalesce(nullif(btrim(v_member.display_name), ''), 'Doctor'), v_ref, 'teleconsult', TRUE, p_amount_php
  ) RETURNING id INTO v_appt_id;

  UPDATE public.video_consults SET
    status = 'waiting', paid_at = NOW(), waiting_since = NOW(),
    paymongo_payment_id = p_payment_id, payment_livemode = p_livemode,
    patient_id = v_patient_id, appointment_id = v_appt_id
  WHERE id = p_id RETURNING * INTO v_row;

  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details) VALUES
    (v_row.clinic_id, NULL, 'video.paid', 'video_consults', v_row.id, jsonb_build_object('amount_php', p_amount_php)),
    (v_row.clinic_id, NULL, 'public_booking.created', 'appointments', v_appt_id, jsonb_build_object('via', 'video'));
  RETURN v_row;
END;
$$;
REVOKE ALL ON FUNCTION public.video_consult_mark_paid(UUID, TEXT, NUMERIC, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.video_consult_mark_paid(UUID, TEXT, NUMERIC, BOOLEAN) TO service_role;

CREATE OR REPLACE FUNCTION public.video_consult_mark_refunded(p_id UUID, p_refund_id TEXT, p_actor UUID)
RETURNS public.video_consults
LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
DECLARE
  v_row public.video_consults;
BEGIN
  SELECT * INTO v_row FROM public.video_consults WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = '22023'; END IF;
  IF v_row.status = 'refunded' THEN RETURN v_row; END IF;
  IF v_row.status <> 'refund_due' THEN RAISE EXCEPTION 'invalid_state' USING ERRCODE = '22023'; END IF;
  UPDATE public.video_consults SET status = 'refunded', refund_id = p_refund_id, refunded_at = NOW()
  WHERE id = p_id RETURNING * INTO v_row;
  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (v_row.clinic_id, p_actor, 'video.refunded', 'video_consults', v_row.id, jsonb_build_object('amount_php', v_row.fee_php));
  RETURN v_row;
END;
$$;
REVOKE ALL ON FUNCTION public.video_consult_mark_refunded(UUID, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.video_consult_mark_refunded(UUID, TEXT, UUID) TO service_role;

-- -----------------------------------------------------------------------------
-- 6. Staff (doctors and owners): start, end, or decline a video visit.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.video_consult_start(p_id UUID, p_meeting_id TEXT)
RETURNS public.video_consults
LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
DECLARE
  v_row public.video_consults;
  v_me public.clinic_members;
BEGIN
  SELECT * INTO v_row FROM public.video_consults WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR NOT public.is_clinic_clinician(v_row.clinic_id) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = '22023';
  END IF;
  IF NOT public.clinic_has_video_consult(v_row.clinic_id) THEN
    RAISE EXCEPTION 'addon_required' USING ERRCODE = '22023';
  END IF;
  IF v_row.status = 'in_call' THEN RETURN v_row; END IF; -- rejoin
  IF v_row.status <> 'waiting' THEN RAISE EXCEPTION 'invalid_state' USING ERRCODE = '22023'; END IF;
  IF coalesce(btrim(p_meeting_id), '') = '' AND v_row.meeting_id IS NULL THEN
    RAISE EXCEPTION 'meeting_required' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_me FROM public.clinic_members
  WHERE clinic_id = v_row.clinic_id AND user_id = auth.uid() AND is_active;

  UPDATE public.video_consults SET
    status = 'in_call', call_started_at = coalesce(call_started_at, NOW()),
    meeting_id = coalesce(meeting_id, p_meeting_id),
    member_id = coalesce(member_id, v_me.id)
  WHERE id = p_id RETURNING * INTO v_row;

  UPDATE public.appointments SET status = 'in_consult', consult_started_at = coalesce(consult_started_at, NOW())
  WHERE id = v_row.appointment_id AND status IN ('scheduled', 'waiting');

  UPDATE public.doctor_presence SET status = 'busy', last_seen_at = NOW(), updated_at = NOW()
  WHERE member_id = v_me.id AND status = 'online';

  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (v_row.clinic_id, auth.uid(), 'video.call_started', 'video_consults', v_row.id, '{}'::jsonb);
  RETURN v_row;
END;
$$;
REVOKE ALL ON FUNCTION public.video_consult_start(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.video_consult_start(UUID, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.video_consult_end(p_id UUID)
RETURNS public.video_consults
LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
DECLARE
  v_row public.video_consults;
BEGIN
  SELECT * INTO v_row FROM public.video_consults WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR NOT public.is_clinic_clinician(v_row.clinic_id) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = '22023';
  END IF;
  IF v_row.status = 'completed' THEN RETURN v_row; END IF;
  IF v_row.status <> 'in_call' THEN RAISE EXCEPTION 'invalid_state' USING ERRCODE = '22023'; END IF;

  UPDATE public.video_consults SET status = 'completed', call_ended_at = NOW()
  WHERE id = p_id RETURNING * INTO v_row;

  -- Back to Online for the next patient (only if the heartbeat is still alive).
  UPDATE public.doctor_presence p SET status = 'online', updated_at = NOW()
  FROM public.clinic_members m
  WHERE m.id = p.member_id AND m.clinic_id = v_row.clinic_id AND m.user_id = auth.uid()
    AND p.status = 'busy' AND public.video_presence_fresh(p.last_seen_at);

  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (v_row.clinic_id, auth.uid(), 'video.call_ended', 'video_consults', v_row.id,
          jsonb_build_object('minutes', round(extract(epoch FROM (v_row.call_ended_at - v_row.call_started_at)) / 60.0, 1)));
  RETURN v_row;
END;
$$;
REVOKE ALL ON FUNCTION public.video_consult_end(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.video_consult_end(UUID) TO authenticated;

-- The doctor can't take this patient: the clinic owes the refund.
CREATE OR REPLACE FUNCTION public.video_consult_decline(p_id UUID)
RETURNS public.video_consults
LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
DECLARE
  v_row public.video_consults;
BEGIN
  SELECT * INTO v_row FROM public.video_consults WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR NOT public.is_clinic_clinician(v_row.clinic_id) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = '22023';
  END IF;
  IF v_row.status <> 'waiting' THEN RAISE EXCEPTION 'invalid_state' USING ERRCODE = '22023'; END IF;

  UPDATE public.video_consults SET
    status = CASE WHEN paid_at IS NULL THEN 'cancelled' ELSE 'refund_due' END,
    refund_reason = CASE WHEN paid_at IS NULL THEN NULL ELSE 'declined_by_doctor' END
  WHERE id = p_id RETURNING * INTO v_row;
  IF v_row.source = 'on_demand' THEN
    UPDATE public.appointments SET status = 'cancelled'
    WHERE id = v_row.appointment_id AND status IN ('scheduled', 'waiting');
  END IF;

  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (v_row.clinic_id, auth.uid(), 'video.declined', 'video_consults', v_row.id, '{}'::jsonb);
  RETURN v_row;
END;
$$;
REVOKE ALL ON FUNCTION public.video_consult_decline(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.video_consult_decline(UUID) TO authenticated;

-- A booked teleconsult gets a video room (and a new patient link each time
-- the doctor asks for one). The clinic collects payment as it does today.
CREATE OR REPLACE FUNCTION public.video_consult_for_appointment(p_appointment_id UUID, p_join_hash TEXT)
RETURNS public.video_consults
LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
DECLARE
  v_appt public.appointments;
  v_patient public.patients;
  v_me public.clinic_members;
  v_row public.video_consults;
  v_mobile TEXT;
BEGIN
  SELECT * INTO v_appt FROM public.appointments WHERE id = p_appointment_id FOR UPDATE;
  IF NOT FOUND OR NOT public.is_clinic_clinician(v_appt.clinic_id) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = '22023';
  END IF;
  IF NOT public.clinic_has_video_consult(v_appt.clinic_id) THEN
    RAISE EXCEPTION 'addon_required' USING ERRCODE = '22023';
  END IF;
  IF v_appt.status NOT IN ('scheduled', 'waiting', 'in_consult') THEN
    RAISE EXCEPTION 'invalid_state' USING ERRCODE = '22023';
  END IF;
  IF p_join_hash IS NULL OR p_join_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid_hash' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_patient FROM public.patients WHERE id = v_appt.patient_id;
  SELECT * INTO v_me FROM public.clinic_members WHERE clinic_id = v_appt.clinic_id AND user_id = auth.uid() AND is_active;
  v_mobile := CASE WHEN v_patient.mobile_number ~ '^09\d{9}$' THEN v_patient.mobile_number END;

  SELECT * INTO v_row FROM public.video_consults WHERE appointment_id = p_appointment_id FOR UPDATE;
  IF FOUND THEN
    IF v_row.status IN ('completed', 'cancelled', 'expired') THEN
      -- A second call for the same visit (dropped line): a fresh room.
      UPDATE public.video_consults SET status = 'waiting', join_hash = p_join_hash, meeting_id = NULL,
        waiting_since = NOW(), call_started_at = NULL, call_ended_at = NULL
      WHERE id = v_row.id RETURNING * INTO v_row;
    ELSIF v_row.status IN ('waiting', 'in_call') THEN
      UPDATE public.video_consults SET join_hash = p_join_hash WHERE id = v_row.id RETURNING * INTO v_row;
    ELSE
      RAISE EXCEPTION 'invalid_state' USING ERRCODE = '22023';
    END IF;
  ELSE
    INSERT INTO public.video_consults (
      clinic_id, member_id, source, status, full_name, mobile, birth_date, patient_id, appointment_id,
      join_hash, waiting_since, fee_php
    ) VALUES (
      v_appt.clinic_id, coalesce(v_appt.doctor_id, v_me.id), 'scheduled', 'waiting', v_patient.full_name, v_mobile,
      v_patient.birth_date, v_patient.id, v_appt.id, p_join_hash, NOW(), v_appt.fee_php
    ) RETURNING * INTO v_row;
  END IF;

  UPDATE public.appointments SET consult_type = 'teleconsult' WHERE id = v_appt.id AND consult_type <> 'teleconsult';
  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (v_appt.clinic_id, auth.uid(), 'video.link_created', 'video_consults', v_row.id, '{}'::jsonb);
  RETURN v_row;
END;
$$;
REVOKE ALL ON FUNCTION public.video_consult_for_appointment(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.video_consult_for_appointment(UUID, TEXT) TO authenticated;

-- Patient side of a scheduled video visit: consent before joining (stored once).
CREATE OR REPLACE FUNCTION public.video_consult_patient_consent(p_id UUID, p_consent_version TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
DECLARE
  v_row public.video_consults;
BEGIN
  SELECT * INTO v_row FROM public.video_consults WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = '22023'; END IF;
  IF v_row.consent_at IS NOT NULL THEN RETURN; END IF;
  UPDATE public.video_consults SET consent_at = NOW(), consent_version = p_consent_version WHERE id = p_id;
  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (v_row.clinic_id, NULL, 'video.consent_given', 'video_consults', v_row.id,
          jsonb_build_object('consent_version', p_consent_version));
END;
$$;
REVOKE ALL ON FUNCTION public.video_consult_patient_consent(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.video_consult_patient_consent(UUID, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 7. Add-on switches: 032's functions plus addon_video_consult.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_clinic_upgrade(
  p_clinic_id UUID,
  p_code TEXT,
  p_quantity INT DEFAULT 1,
  p_invoice_item_id UUID DEFAULT NULL,
  p_actor UUID DEFAULT NULL
) RETURNS public.clinic_upgrades
LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
DECLARE
  v_item public.upgrade_catalog;
  v_clinic public.clinics;
  v_existing public.clinic_upgrades;
  v_qty INT := coalesce(p_quantity, 1);
  v_details JSONB := '{}'::jsonb;
  v_upgrade public.clinic_upgrades;
  v_is_flag BOOLEAN;
BEGIN
  IF p_invoice_item_id IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.clinic_upgrades WHERE invoice_item_id = p_invoice_item_id;
    IF FOUND THEN RETURN v_existing; END IF;
  END IF;

  SELECT * INTO v_item FROM public.upgrade_catalog WHERE code = p_code AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown_code' USING ERRCODE = '22023'; END IF;
  IF v_qty < 1 OR v_qty > 1000 THEN RAISE EXCEPTION 'invalid_quantity' USING ERRCODE = '22023'; END IF;

  SELECT * INTO v_clinic FROM public.clinics WHERE id = p_clinic_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = '22023'; END IF;

  v_is_flag := p_code IN ('addon_dispensary', 'addon_custom_templates', 'addon_audit_logs', 'addon_staff_chat',
                         'addon_reports', 'addon_billing', 'addon_video_consult');
  IF v_is_flag THEN v_qty := 1; END IF;

  CASE p_code
    WHEN 'addon_dispensary' THEN
      v_details := jsonb_build_object('already_active', v_clinic.has_dispensary);
      UPDATE public.clinics SET has_dispensary = TRUE WHERE id = p_clinic_id;
    WHEN 'addon_custom_templates' THEN
      v_details := jsonb_build_object('already_active', v_clinic.has_custom_templates);
      UPDATE public.clinics SET has_custom_templates = TRUE WHERE id = p_clinic_id;
    WHEN 'addon_audit_logs' THEN
      v_details := jsonb_build_object('already_active', v_clinic.has_audit_logs);
      UPDATE public.clinics SET has_audit_logs = TRUE WHERE id = p_clinic_id;
    WHEN 'addon_staff_chat' THEN
      v_details := jsonb_build_object('already_active', v_clinic.has_staff_chat);
      UPDATE public.clinics SET has_staff_chat = TRUE WHERE id = p_clinic_id;
    WHEN 'addon_reports' THEN
      v_details := jsonb_build_object('already_active', v_clinic.reports_addon_enabled);
      UPDATE public.clinics SET reports_addon_enabled = TRUE WHERE id = p_clinic_id;
    WHEN 'addon_billing' THEN
      v_details := jsonb_build_object('already_active', v_clinic.billing_addon_enabled);
      UPDATE public.clinics SET billing_addon_enabled = TRUE WHERE id = p_clinic_id;
    WHEN 'addon_video_consult' THEN
      v_details := jsonb_build_object('already_active', v_clinic.has_video_consult);
      UPDATE public.clinics SET has_video_consult = TRUE WHERE id = p_clinic_id;
    WHEN 'addon_sms_500' THEN
      UPDATE public.clinics SET sms_credits_balance = sms_credits_balance + 500 * v_qty WHERE id = p_clinic_id;
      v_details := jsonb_build_object('credits', 500 * v_qty, 'balance_after', v_clinic.sms_credits_balance + 500 * v_qty);
    WHEN 'addon_extra_doctor' THEN
      UPDATE public.clinics SET max_doctors = least(max_doctors + v_qty, 999) WHERE id = p_clinic_id;
      v_details := jsonb_build_object('max_doctors', least(v_clinic.max_doctors + v_qty, 999));
    WHEN 'addon_extra_branch' THEN
      UPDATE public.clinics SET max_branches = least(max_branches + v_qty, 999) WHERE id = p_clinic_id;
      v_details := jsonb_build_object('max_branches', least(v_clinic.max_branches + v_qty, 999));
    WHEN 'addon_storage_25gb' THEN
      UPDATE public.clinics SET storage_quota_bytes = storage_quota_bytes + 26843545600::bigint * v_qty WHERE id = p_clinic_id;
      v_details := jsonb_build_object('storage_quota_bytes', v_clinic.storage_quota_bytes + 26843545600::bigint * v_qty);
    ELSE
      -- service_*: one-time Done-For-You work, nothing to switch on.
      IF v_item.billing_type <> 'one_time' THEN
        RAISE EXCEPTION 'unknown_code' USING ERRCODE = '22023';
      END IF;
  END CASE;

  IF v_item.billing_type = 'recurring' THEN
    INSERT INTO public.clinic_addons AS a (clinic_id, code, quantity, monthly_price_php)
    VALUES (p_clinic_id, p_code, v_qty, v_item.price_php)
    ON CONFLICT (clinic_id, code) DO UPDATE SET
      quantity = CASE WHEN v_is_flag THEN 1 ELSE a.quantity + v_qty END,
      monthly_price_php = EXCLUDED.monthly_price_php,
      updated_at = NOW();
  END IF;

  INSERT INTO public.clinic_upgrades (clinic_id, code, action, quantity, billing_type, amount_php, invoice_item_id, details, applied_by)
  VALUES (p_clinic_id, p_code, 'applied', v_qty, v_item.billing_type, v_item.price_php * v_qty, p_invoice_item_id, v_details, p_actor)
  RETURNING * INTO v_upgrade;

  IF p_code = 'addon_sms_500' THEN
    INSERT INTO public.sms_credit_ledger (clinic_id, delta, balance_after, reason, upgrade_id)
    VALUES (p_clinic_id, 500 * v_qty, v_clinic.sms_credits_balance + 500 * v_qty, 'top_up', v_upgrade.id);
  END IF;

  UPDATE public.clinic_upgrade_requests SET status = 'applied', resolved_at = NOW()
  WHERE clinic_id = p_clinic_id AND code = p_code AND status = 'open';

  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (p_clinic_id, p_actor, 'admin.upgrade_applied', 'clinic_upgrades', v_upgrade.id,
          jsonb_build_object('code', p_code, 'quantity', v_qty) || v_details);

  RETURN v_upgrade;
END;
$$;
REVOKE ALL ON FUNCTION public.apply_clinic_upgrade(UUID, TEXT, INT, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_clinic_upgrade(UUID, TEXT, INT, UUID, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.remove_clinic_addon(
  p_clinic_id UUID,
  p_code TEXT,
  p_quantity INT DEFAULT 1,
  p_actor UUID DEFAULT NULL
) RETURNS public.clinic_upgrades
LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
DECLARE
  v_addon public.clinic_addons;
  v_clinic public.clinics;
  v_qty INT := coalesce(p_quantity, 1);
  v_doctors INT;
  v_upgrade public.clinic_upgrades;
BEGIN
  SELECT * INTO v_clinic FROM public.clinics WHERE id = p_clinic_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = '22023'; END IF;
  SELECT * INTO v_addon FROM public.clinic_addons WHERE clinic_id = p_clinic_id AND code = p_code FOR UPDATE;
  IF NOT FOUND OR v_addon.quantity < 1 THEN RAISE EXCEPTION 'not_active' USING ERRCODE = '22023'; END IF;
  IF p_code IN ('addon_dispensary', 'addon_custom_templates', 'addon_audit_logs', 'addon_staff_chat',
                'addon_reports', 'addon_billing', 'addon_video_consult') THEN v_qty := 1; END IF;
  IF v_qty < 1 OR v_qty > v_addon.quantity THEN RAISE EXCEPTION 'invalid_quantity' USING ERRCODE = '22023'; END IF;

  CASE p_code
    WHEN 'addon_dispensary' THEN UPDATE public.clinics SET has_dispensary = FALSE WHERE id = p_clinic_id;
    WHEN 'addon_custom_templates' THEN UPDATE public.clinics SET has_custom_templates = FALSE WHERE id = p_clinic_id;
    WHEN 'addon_audit_logs' THEN UPDATE public.clinics SET has_audit_logs = FALSE WHERE id = p_clinic_id;
    WHEN 'addon_staff_chat' THEN UPDATE public.clinics SET has_staff_chat = FALSE WHERE id = p_clinic_id;
    WHEN 'addon_reports' THEN UPDATE public.clinics SET reports_addon_enabled = FALSE WHERE id = p_clinic_id;
    WHEN 'addon_billing' THEN UPDATE public.clinics SET billing_addon_enabled = FALSE WHERE id = p_clinic_id;
    WHEN 'addon_video_consult' THEN
      UPDATE public.clinics SET has_video_consult = FALSE WHERE id = p_clinic_id;
      -- Package A without the add-on: doctors go offline at once.
      IF v_clinic.plan_tier = 'A' THEN
        UPDATE public.doctor_presence SET status = 'offline', updated_at = NOW() WHERE clinic_id = p_clinic_id;
      END IF;
    WHEN 'addon_extra_doctor' THEN
      SELECT count(*) INTO v_doctors FROM public.clinic_members
      WHERE clinic_id = p_clinic_id AND role = 'doctor' AND is_active;
      IF v_doctors > v_clinic.max_doctors - v_qty THEN RAISE EXCEPTION 'seats_in_use' USING ERRCODE = '22023'; END IF;
      UPDATE public.clinics SET max_doctors = greatest(max_doctors - v_qty, 1) WHERE id = p_clinic_id;
    WHEN 'addon_extra_branch' THEN
      UPDATE public.clinics SET max_branches = greatest(max_branches - v_qty, 1) WHERE id = p_clinic_id;
    WHEN 'addon_storage_25gb' THEN
      IF v_clinic.storage_used_bytes > v_clinic.storage_quota_bytes - 26843545600::bigint * v_qty THEN
        RAISE EXCEPTION 'storage_in_use' USING ERRCODE = '22023';
      END IF;
      UPDATE public.clinics SET storage_quota_bytes = storage_quota_bytes - 26843545600::bigint * v_qty WHERE id = p_clinic_id;
    ELSE RAISE EXCEPTION 'not_active' USING ERRCODE = '22023';
  END CASE;

  IF v_addon.quantity - v_qty = 0 THEN
    DELETE FROM public.clinic_addons WHERE clinic_id = p_clinic_id AND code = p_code;
  ELSE
    UPDATE public.clinic_addons SET quantity = quantity - v_qty, updated_at = NOW()
    WHERE clinic_id = p_clinic_id AND code = p_code;
  END IF;

  INSERT INTO public.clinic_upgrades (clinic_id, code, action, quantity, billing_type, amount_php, applied_by)
  VALUES (p_clinic_id, p_code, 'removed', v_qty, 'recurring', 0, p_actor)
  RETURNING * INTO v_upgrade;

  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (p_clinic_id, p_actor, 'admin.addon_removed', 'clinic_upgrades', v_upgrade.id,
          jsonb_build_object('code', p_code, 'quantity', v_qty));
  RETURN v_upgrade;
END;
$$;
REVOKE ALL ON FUNCTION public.remove_clinic_addon(UUID, TEXT, INT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.remove_clinic_addon(UUID, TEXT, INT, UUID) TO service_role;
