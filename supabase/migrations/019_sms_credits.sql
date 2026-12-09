-- =============================================================================
-- 019: Prepaid SMS credits replace the on/off SMS add-on.
--
--   * A clinic sends SMS (booking confirmations, day-before reminders) while
--     clinics.sms_credits_balance > 0. Email stays free for every clinic.
--   * Clinics that had the old add-on (clinics.sms_addon_enabled) get a
--     one-time starting balance of 500 credits ('starting_balance' ledger row).
--     The flag is no longer read anywhere.
--   * spend_sms_credits(): the server spends credits BEFORE it sends. One
--     credit per 160-character SMS (153 per part when longer). Atomic, never
--     goes below zero, and charges a booking's confirmation only once.
--   * refund_sms_credits(): gives credits back when the provider rejects the
--     SMS. Only refunds an outstanding spend, so it can never mint credits.
--   * adjust_sms_credits(): the VELTY team's manual correction, with a note.
--   * The confirmation badge follows SMS when a confirmation credit was spent
--     for that booking, else email.
--   All three are service role only. Owners read the ledger (014 RLS).
-- Idempotent: safe to run twice.
-- =============================================================================

ALTER TABLE public.sms_credit_ledger
  ADD COLUMN IF NOT EXISTS note TEXT;

ALTER TABLE public.sms_credit_ledger DROP CONSTRAINT IF EXISTS sms_credit_ledger_reason_check;
ALTER TABLE public.sms_credit_ledger ADD CONSTRAINT sms_credit_ledger_reason_check
  CHECK (reason IN ('top_up', 'reminder', 'confirmation', 'adjustment', 'refund', 'starting_balance'));
DO $$ BEGIN
  ALTER TABLE public.sms_credit_ledger ADD CONSTRAINT sms_credit_ledger_note_check
    CHECK (note IS NULL OR char_length(note) <= 200);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_sms_credit_ledger_appointment
  ON public.sms_credit_ledger(appointment_id) WHERE appointment_id IS NOT NULL;

COMMENT ON COLUMN public.clinics.sms_addon_enabled IS
  'Deprecated by 019: SMS sends while sms_credits_balance > 0. Kept for history only.';

-- -----------------------------------------------------------------------------
-- 1. One-time starting balance for clinics on the old SMS add-on
-- -----------------------------------------------------------------------------
WITH eligible AS (
  SELECT c.id FROM public.clinics c
  WHERE c.sms_addon_enabled
    AND NOT EXISTS (
      SELECT 1 FROM public.sms_credit_ledger l WHERE l.clinic_id = c.id AND l.reason = 'starting_balance'
    )
), bumped AS (
  UPDATE public.clinics c SET sms_credits_balance = c.sms_credits_balance + 500
  FROM eligible WHERE c.id = eligible.id
  RETURNING c.id, c.sms_credits_balance
)
INSERT INTO public.sms_credit_ledger (clinic_id, delta, balance_after, reason, note)
SELECT id, 500, sms_credits_balance, 'starting_balance', 'Starting balance for the former SMS add-on'
FROM bumped;

-- -----------------------------------------------------------------------------
-- 2. Spend, refund, adjust
-- -----------------------------------------------------------------------------

-- Returns the balance after spending, or NULL when the clinic has too few
-- credits or this booking's confirmation was already charged (do not send).
CREATE OR REPLACE FUNCTION public.spend_sms_credits(
  p_clinic_id UUID,
  p_booking_ref TEXT,
  p_reason TEXT,
  p_credits INT DEFAULT 1
) RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_appt UUID;
  v_balance INT;
  v_spent INT;
  v_refunded INT;
BEGIN
  IF p_reason NOT IN ('confirmation', 'reminder') THEN RAISE EXCEPTION 'invalid_reason'; END IF;
  IF p_credits IS NULL OR p_credits < 1 OR p_credits > 5 THEN RAISE EXCEPTION 'invalid_credits'; END IF;

  SELECT id INTO v_appt FROM public.appointments
  WHERE clinic_id = p_clinic_id AND booking_ref = p_booking_ref;
  IF v_appt IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;

  -- Serialise spends per booking so the duplicate check below is reliable.
  PERFORM pg_advisory_xact_lock(hashtext('sms_spend:' || v_appt::text));
  SELECT count(*) FILTER (WHERE reason = p_reason), count(*) FILTER (WHERE reason = 'refund' AND note = p_reason)
  INTO v_spent, v_refunded
  FROM public.sms_credit_ledger WHERE appointment_id = v_appt;
  IF v_spent > v_refunded THEN RETURN NULL; END IF;

  UPDATE public.clinics SET sms_credits_balance = sms_credits_balance - p_credits
  WHERE id = p_clinic_id AND status = 'active' AND sms_credits_balance >= p_credits
  RETURNING sms_credits_balance INTO v_balance;
  IF v_balance IS NULL THEN RETURN NULL; END IF;

  INSERT INTO public.sms_credit_ledger (clinic_id, delta, balance_after, reason, appointment_id)
  VALUES (p_clinic_id, -p_credits, v_balance, p_reason, v_appt);
  RETURN v_balance;
END $$;
REVOKE ALL ON FUNCTION public.spend_sms_credits(UUID, TEXT, TEXT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.spend_sms_credits(UUID, TEXT, TEXT, INT) TO service_role;

-- Gives back the credits of the latest outstanding spend for this booking and
-- reason. Returns the balance after, or NULL when there is nothing to refund.
CREATE OR REPLACE FUNCTION public.refund_sms_credits(
  p_clinic_id UUID,
  p_booking_ref TEXT,
  p_reason TEXT
) RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_appt UUID;
  v_spent INT;
  v_refunded INT;
  v_credits INT;
  v_balance INT;
BEGIN
  IF p_reason NOT IN ('confirmation', 'reminder') THEN RAISE EXCEPTION 'invalid_reason'; END IF;
  SELECT id INTO v_appt FROM public.appointments
  WHERE clinic_id = p_clinic_id AND booking_ref = p_booking_ref;
  IF v_appt IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('sms_spend:' || v_appt::text));
  SELECT count(*) FILTER (WHERE reason = p_reason), count(*) FILTER (WHERE reason = 'refund' AND note = p_reason)
  INTO v_spent, v_refunded
  FROM public.sms_credit_ledger WHERE appointment_id = v_appt;
  IF v_spent <= v_refunded THEN RETURN NULL; END IF;

  SELECT -delta INTO v_credits FROM public.sms_credit_ledger
  WHERE appointment_id = v_appt AND reason = p_reason
  ORDER BY created_at DESC, id DESC LIMIT 1;

  UPDATE public.clinics SET sms_credits_balance = sms_credits_balance + v_credits
  WHERE id = p_clinic_id RETURNING sms_credits_balance INTO v_balance;

  INSERT INTO public.sms_credit_ledger (clinic_id, delta, balance_after, reason, appointment_id, note)
  VALUES (p_clinic_id, v_credits, v_balance, 'refund', v_appt, p_reason);
  RETURN v_balance;
END $$;
REVOKE ALL ON FUNCTION public.refund_sms_credits(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refund_sms_credits(UUID, TEXT, TEXT) TO service_role;

-- The VELTY team's correction (goodwill credits, a mistaken top-up).
CREATE OR REPLACE FUNCTION public.adjust_sms_credits(
  p_clinic_id UUID,
  p_delta INT,
  p_note TEXT
) RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_note TEXT := nullif(btrim(coalesce(p_note, '')), '');
  v_balance INT;
BEGIN
  IF p_delta IS NULL OR p_delta = 0 OR abs(p_delta) > 100000 THEN RAISE EXCEPTION 'invalid_delta'; END IF;
  IF v_note IS NULL OR char_length(v_note) > 200 THEN RAISE EXCEPTION 'note_required'; END IF;

  UPDATE public.clinics SET sms_credits_balance = sms_credits_balance + p_delta
  WHERE id = p_clinic_id AND sms_credits_balance + p_delta >= 0
  RETURNING sms_credits_balance INTO v_balance;
  IF v_balance IS NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.clinics WHERE id = p_clinic_id) THEN RAISE EXCEPTION 'not_found'; END IF;
    RAISE EXCEPTION 'insufficient_balance';
  END IF;

  INSERT INTO public.sms_credit_ledger (clinic_id, delta, balance_after, reason, note)
  VALUES (p_clinic_id, p_delta, v_balance, 'adjustment', v_note);
  RETURN v_balance;
END $$;
REVOKE ALL ON FUNCTION public.adjust_sms_credits(UUID, INT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_sms_credits(UUID, INT, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 3. Reminders and the confirmation badge read credits, not the old flag.
--    The column keeps its name (sms_addon_enabled) so the return type and the
--    callers stay the same; it now means "has SMS credits".
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.due_reminder_rows(p_day DATE, p_clinic_id UUID DEFAULT NULL)
RETURNS TABLE (
  appointment_id UUID,
  clinic_id UUID,
  clinic_name TEXT,
  theme_config JSONB,
  sms_addon_enabled BOOLEAN,
  booking_ref TEXT,
  scheduled_at TIMESTAMPTZ,
  branch_name TEXT,
  requested_doctor TEXT,
  mobile_number TEXT,
  reminder_email TEXT
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT a.id, c.id, c.name, c.theme_config, (c.sms_credits_balance > 0), a.booking_ref, a.scheduled_at,
         a.branch_name, a.requested_doctor, p.mobile_number, a.reminder_email
  FROM public.appointments a
  JOIN public.clinics c ON c.id = a.clinic_id
  JOIN public.patients p ON p.id = a.patient_id
  WHERE a.visit_type = 'online_booking'
    AND a.status = 'scheduled'
    AND a.reminder_sent_at IS NULL
    AND a.booking_ref IS NOT NULL
    AND c.status = 'active'
    AND (p_clinic_id IS NULL OR c.id = p_clinic_id)
    AND a.scheduled_at >= (p_day::timestamp AT TIME ZONE 'Asia/Manila')
    AND a.scheduled_at < ((p_day + 1)::timestamp AT TIME ZONE 'Asia/Manila')
    AND (c.sms_credits_balance > 0 OR a.reminder_email IS NOT NULL)
  ORDER BY a.scheduled_at
$$;
REVOKE ALL ON FUNCTION public.due_reminder_rows(DATE, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.due_reminder_rows(DATE, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.record_booking_notification(
  p_clinic_id UUID,
  p_booking_ref TEXT,
  p_channel TEXT,
  p_status TEXT,
  p_provider TEXT,
  p_provider_message_id TEXT DEFAULT NULL,
  p_error_code TEXT DEFAULT NULL,
  p_kind TEXT DEFAULT 'confirmation'
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_appt UUID;
  v_id UUID;
  v_sms BOOLEAN;
BEGIN
  SELECT id INTO v_appt FROM public.appointments
  WHERE clinic_id = p_clinic_id AND booking_ref = p_booking_ref;
  IF v_appt IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;

  INSERT INTO public.booking_notifications
    (clinic_id, appointment_id, kind, channel, status, provider, provider_message_id, error_code)
  VALUES
    (p_clinic_id, v_appt, p_kind, p_channel, p_status, left(p_provider, 32), left(p_provider_message_id, 128), p_error_code)
  RETURNING id INTO v_id;

  IF p_kind = 'confirmation' THEN
    -- SMS when a confirmation credit was spent for this booking, else email.
    v_sms := EXISTS (
      SELECT 1 FROM public.sms_credit_ledger WHERE appointment_id = v_appt AND reason = 'confirmation'
    );
    IF p_channel = (CASE WHEN v_sms THEN 'sms' ELSE 'email' END) THEN
      UPDATE public.appointments SET confirmation_status = p_status WHERE id = v_appt;
    END IF;
  END IF;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.record_booking_notification(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_booking_notification(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT)
  TO service_role;
