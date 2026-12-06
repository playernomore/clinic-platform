-- 007: day-before appointment reminders.
--
--   * appointments.reminder_email: the email a patient typed when booking,
--     kept only on that appointment (not the patient chart) so the reminder
--     can reach them. Set by the server with the service role after the
--     patient consented on the booking form.
--   * appointments.reminder_sent_at: set when the reminder is claimed, so a
--     visit never gets two reminders even if the job runs twice.
--   * booking_notifications.kind: confirmation | reminder.
--   * claim_due_reminders(day): service role only. Atomically claims
--     tomorrow's still-scheduled online bookings of active clinics and returns
--     what the sender needs. preview_due_reminders(): same rows, no claim.

ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS reminder_email TEXT
    CHECK (reminder_email IS NULL OR (char_length(reminder_email) <= 254 AND reminder_email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$')),
  ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_appointments_reminders
  ON public.appointments(scheduled_at)
  WHERE visit_type = 'online_booking' AND status = 'scheduled' AND reminder_sent_at IS NULL;

ALTER TABLE public.booking_notifications
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'confirmation'
    CHECK (kind IN ('confirmation', 'reminder'));

-- Attach the patient's email to a fresh public booking (service role only).
CREATE OR REPLACE FUNCTION public.set_booking_email(p_clinic_id UUID, p_booking_ref TEXT, p_email TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.appointments
  SET reminder_email = lower(btrim(p_email))
  WHERE clinic_id = p_clinic_id AND booking_ref = p_booking_ref AND visit_type = 'online_booking';
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.set_booking_email(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_booking_email(UUID, TEXT, TEXT) TO service_role;

-- record_booking_notification gains p_kind; the badge tracks confirmations only.
DROP FUNCTION IF EXISTS public.record_booking_notification(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT);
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
BEGIN
  SELECT id INTO v_appt FROM public.appointments
  WHERE clinic_id = p_clinic_id AND booking_ref = p_booking_ref;
  IF v_appt IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;

  INSERT INTO public.booking_notifications
    (clinic_id, appointment_id, kind, channel, status, provider, provider_message_id, error_code)
  VALUES
    (p_clinic_id, v_appt, p_kind, p_channel, p_status, left(p_provider, 32), left(p_provider_message_id, 128), p_error_code)
  RETURNING id INTO v_id;

  IF p_kind = 'confirmation' AND p_channel = (
    SELECT CASE WHEN sms_addon_enabled THEN 'sms' ELSE 'email' END FROM public.clinics WHERE id = p_clinic_id
  ) THEN
    UPDATE public.appointments SET confirmation_status = p_status WHERE id = v_appt;
  END IF;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.record_booking_notification(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_booking_notification(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT)
  TO service_role;

-- Rows due for a reminder on a Manila calendar day. Shared by claim + preview.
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
  SELECT a.id, c.id, c.name, c.theme_config, c.sms_addon_enabled, a.booking_ref, a.scheduled_at,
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
    AND (c.sms_addon_enabled OR a.reminder_email IS NOT NULL)
  ORDER BY a.scheduled_at
$$;
REVOKE ALL ON FUNCTION public.due_reminder_rows(DATE, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.due_reminder_rows(DATE, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.claim_due_reminders(p_day DATE, p_limit INT DEFAULT 500)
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
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY
  WITH due AS (
    SELECT d.* FROM public.due_reminder_rows(p_day) d LIMIT greatest(p_limit, 0)
  ), claimed AS (
    UPDATE public.appointments a SET reminder_sent_at = NOW()
    FROM due WHERE a.id = due.appointment_id AND a.reminder_sent_at IS NULL
    RETURNING a.id AS claimed_id
  )
  SELECT due.* FROM due JOIN claimed ON claimed.claimed_id = due.appointment_id;
END $$;
REVOKE ALL ON FUNCTION public.claim_due_reminders(DATE, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_due_reminders(DATE, INT) TO service_role;
