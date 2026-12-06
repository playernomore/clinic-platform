-- 006: booking confirmations (SMS / email) delivery log.
--
--   * clinics.sms_addon_enabled: SMS confirmations are a paid add-on, set by
--     the platform (service role) like drive_sync_enabled. Off by default;
--     email confirmations are free for every clinic.
--   * appointments.confirmation_status: latest confirmation result for an
--     online booking (SMS when the clinic has the add-on, otherwise email), shown as a badge on the front-desk queue card. Changes
--     reach the queue through the existing Realtime publication.
--   * booking_notifications: one row per send attempt. Holds NO phone number,
--     email address or message text (RA 10173 data minimisation), only the
--     channel, status, provider message id and a short error code.
--   * record_booking_notification(): service role only. Called by the server
--     after it tries to send, keyed by (clinic, booking_ref) because the
--     public booking RPC returns the reference, not the appointment id.

ALTER TABLE public.clinics
  ADD COLUMN IF NOT EXISTS sms_addon_enabled BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS confirmation_status TEXT
    CHECK (confirmation_status IN ('sent', 'failed', 'skipped'));

CREATE TABLE IF NOT EXISTS public.booking_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  appointment_id UUID NOT NULL REFERENCES public.appointments(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('sms', 'email')),
  status TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'skipped')),
  provider TEXT NOT NULL,
  provider_message_id TEXT,
  error_code TEXT CHECK (error_code IS NULL OR error_code ~ '^[a-z0-9_]{1,64}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_booking_notifications_appt
  ON public.booking_notifications(clinic_id, appointment_id);

ALTER TABLE public.booking_notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.booking_notifications FROM anon, authenticated;

-- Staff may read their own clinic's delivery log (no PII in it).
DROP POLICY IF EXISTS "Members read booking notifications" ON public.booking_notifications;
CREATE POLICY "Members read booking notifications" ON public.booking_notifications
  FOR SELECT TO authenticated
  USING (public.is_clinic_member(clinic_id));
GRANT SELECT ON public.booking_notifications TO authenticated;

CREATE OR REPLACE FUNCTION public.record_booking_notification(
  p_clinic_id UUID,
  p_booking_ref TEXT,
  p_channel TEXT,
  p_status TEXT,
  p_provider TEXT,
  p_provider_message_id TEXT DEFAULT NULL,
  p_error_code TEXT DEFAULT NULL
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
    (clinic_id, appointment_id, channel, status, provider, provider_message_id, error_code)
  VALUES
    (p_clinic_id, v_appt, p_channel, p_status, left(p_provider, 32), left(p_provider_message_id, 128), p_error_code)
  RETURNING id INTO v_id;

  -- The badge follows SMS when the clinic has the add-on, else email.
  IF p_channel = (SELECT CASE WHEN sms_addon_enabled THEN 'sms' ELSE 'email' END
                  FROM public.clinics WHERE id = p_clinic_id) THEN
    UPDATE public.appointments SET confirmation_status = p_status WHERE id = v_appt;
  END IF;
  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION public.record_booking_notification(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_booking_notification(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT)
  TO service_role;
