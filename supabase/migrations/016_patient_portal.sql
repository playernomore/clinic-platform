-- =============================================================================
-- 016: Patient portal, teleconsult and pay-to-unlock documents.
--
--   * Staff create a portal link for a patient (/p/<code>). The 16-character
--     code is stored only as a SHA-256 hash; a new link turns off the old one.
--     Every portal action also asks for the last 4 digits of the patient's
--     mobile number, with the same lock rules as 012 (5 wrong tries = 30 min).
--   * The portal lists the patient's visits (last 180 days and upcoming), the
--     meeting link of an active teleconsult, and their e-Rx, lab requests and
--     medical certificates. No SOAP notes, no other patients.
--   * appointments.release_docs_on_payment holds those documents until the
--     visit is marked paid. The patient can upload a proof of payment; staff
--     check it and press Mark paid. Saving a fully paid visit bill (009) marks
--     the visit paid too.
--   * payment-proofs bucket: private, no policies. The server writes and reads
--     it with the service role after the RPC checks.
-- Idempotent: safe to run twice.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Portal tokens (no table grants, RLS on, no policies)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.patient_portal_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL UNIQUE,
  failed_attempts INT NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  last_used_at TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_portal_tokens_patient ON public.patient_portal_tokens(patient_id) WHERE revoked_at IS NULL;
ALTER TABLE public.patient_portal_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.patient_portal_tokens FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. Staff: issue a portal link (any member of the patient's clinic)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.issue_portal_link(p_patient_id UUID)
RETURNS TEXT LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_alphabet CONSTANT TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  v_patient public.patients%ROWTYPE;
  v_bytes BYTEA;
  v_code TEXT;
BEGIN
  SELECT * INTO v_patient FROM public.patients WHERE id = p_patient_id;
  IF NOT FOUND OR NOT public.is_clinic_member(v_patient.clinic_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF coalesce(v_patient.mobile_number, '') !~ '\d{4}$' THEN
    RAISE EXCEPTION 'no_mobile' USING ERRCODE = '22023';
  END IF;

  UPDATE public.patient_portal_tokens SET revoked_at = NOW()
  WHERE patient_id = p_patient_id AND revoked_at IS NULL;

  LOOP
    v_bytes := sha256(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()));
    v_code := '';
    FOR i IN 0..15 LOOP
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 57) + 1, 1);
    END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.patient_portal_tokens WHERE code_hash = public.manage_code_hash(v_code));
  END LOOP;

  INSERT INTO public.patient_portal_tokens (clinic_id, patient_id, code_hash, created_by)
  VALUES (v_patient.clinic_id, p_patient_id, public.manage_code_hash(v_code), auth.uid());
  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (v_patient.clinic_id, auth.uid(), 'patient.portal_link_issued', 'patients', p_patient_id, '{}'::jsonb);
  RETURN v_code;
END $$;
REVOKE ALL ON FUNCTION public.issue_portal_link(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.issue_portal_link(UUID) TO authenticated;

-- Turns the patient's link off without issuing a new one.
CREATE OR REPLACE FUNCTION public.revoke_portal_link(p_patient_id UUID)
RETURNS VOID LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_clinic UUID;
BEGIN
  SELECT clinic_id INTO v_clinic FROM public.patients WHERE id = p_patient_id;
  IF v_clinic IS NULL OR NOT public.is_clinic_member(v_clinic) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  UPDATE public.patient_portal_tokens SET revoked_at = NOW()
  WHERE patient_id = p_patient_id AND revoked_at IS NULL;
  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (v_clinic, auth.uid(), 'patient.portal_link_revoked', 'patients', p_patient_id, '{}'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.revoke_portal_link(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_portal_link(UUID) TO authenticated;

-- -----------------------------------------------------------------------------
-- 3. Code + last 4 digits check. Never raises, so the counter is kept.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.portal_verify(p_code TEXT, p_last4 TEXT)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_token public.patient_portal_tokens%ROWTYPE;
  v_mobile TEXT;
  v_status TEXT;
BEGIN
  IF coalesce(p_code, '') !~ '^[A-Za-z0-9]{16}$' THEN RETURN jsonb_build_object('error', 'not_found'); END IF;
  SELECT * INTO v_token FROM public.patient_portal_tokens
  WHERE code_hash = public.manage_code_hash(p_code) FOR UPDATE;
  IF NOT FOUND OR v_token.revoked_at IS NOT NULL THEN RETURN jsonb_build_object('error', 'not_found'); END IF;
  SELECT status INTO v_status FROM public.clinics WHERE id = v_token.clinic_id;
  IF v_status IS DISTINCT FROM 'active' THEN RETURN jsonb_build_object('error', 'not_found'); END IF;
  IF v_token.locked_until IS NOT NULL AND v_token.locked_until > NOW() THEN
    RETURN jsonb_build_object('error', 'locked', 'locked_until', v_token.locked_until);
  END IF;

  SELECT mobile_number INTO v_mobile FROM public.patients WHERE id = v_token.patient_id;
  IF coalesce(p_last4, '') !~ '^\d{4}$' OR v_mobile IS NULL OR right(v_mobile, 4) <> p_last4 THEN
    IF v_token.failed_attempts + 1 >= 5 THEN
      UPDATE public.patient_portal_tokens SET failed_attempts = 0, locked_until = NOW() + INTERVAL '30 minutes'
      WHERE id = v_token.id;
      RETURN jsonb_build_object('error', 'locked', 'locked_until', NOW() + INTERVAL '30 minutes');
    END IF;
    UPDATE public.patient_portal_tokens SET failed_attempts = failed_attempts + 1 WHERE id = v_token.id;
    RETURN jsonb_build_object('error', 'wrong_digits', 'attempts_left', 4 - v_token.failed_attempts);
  END IF;

  UPDATE public.patient_portal_tokens
  SET failed_attempts = 0, locked_until = NULL, last_used_at = NOW()
  WHERE id = v_token.id;
  RETURN jsonb_build_object('patient_id', v_token.patient_id, 'clinic_id', v_token.clinic_id);
END $$;
REVOKE ALL ON FUNCTION public.portal_verify(TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- Documents the portal may list: e-Rx, lab requests, medical certificates.
CREATE OR REPLACE FUNCTION public.portal_document_type(p_type TEXT)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE AS $$
  SELECT p_type IN ('prescription', 'lab_request', 'medical_cert');
$$;

-- -----------------------------------------------------------------------------
-- 4. What the portal shows. Initials only, no notes text, no SOAP notes.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_patient_portal(p_code TEXT, p_last4 TEXT)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_check JSONB := public.portal_verify(p_code, p_last4);
  v_patient UUID;
  v_clinic UUID;
  v_visits JSONB;
BEGIN
  IF v_check ? 'error' THEN RETURN v_check; END IF;
  v_patient := (v_check->>'patient_id')::uuid;
  v_clinic := (v_check->>'clinic_id')::uuid;

  SELECT coalesce(jsonb_agg(v ORDER BY (v->>'scheduled_at') DESC), '[]'::jsonb) INTO v_visits
  FROM (
    SELECT jsonb_build_object(
      'id', a.id,
      'scheduled_at', a.scheduled_at,
      'branch_name', a.branch_name,
      'requested_doctor', a.requested_doctor,
      'status', a.status,
      'consult_type', a.consult_type,
      'meeting_url', CASE
        WHEN a.consult_type = 'teleconsult' AND a.status IN ('scheduled', 'waiting', 'in_consult')
        THEN a.meeting_url END,
      'is_paid', a.is_paid,
      'hold_documents', a.release_docs_on_payment,
      'payment_proof_sent', a.payment_proof_path IS NOT NULL,
      'amount_due_php', (
        SELECT b.patient_due_php FROM public.visit_bills b
        WHERE b.appointment_id = a.id AND b.voided_at IS NULL LIMIT 1
      ),
      'documents', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'id', r.id,
          'record_type', r.record_type,
          'created_at', r.created_at,
          'locked', a.release_docs_on_payment AND NOT a.is_paid
        ) ORDER BY r.created_at)
        FROM public.medical_records r
        WHERE r.appointment_id = a.id AND r.patient_id = v_patient
          AND public.portal_document_type(r.record_type) AND r.clinical_notes IS NOT NULL
      ), '[]'::jsonb)
    ) AS v
    FROM public.appointments a
    WHERE a.patient_id = v_patient AND a.clinic_id = v_clinic
      AND a.scheduled_at > NOW() - INTERVAL '180 days'
    ORDER BY a.scheduled_at DESC
    LIMIT 30
  ) visits;

  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (v_clinic, NULL, 'patient.portal_viewed', 'patients', v_patient, '{}'::jsonb);

  RETURN jsonb_build_object(
    'clinic_id', v_clinic,
    'patient_initials', (SELECT public.mask_initials(full_name) FROM public.patients WHERE id = v_patient),
    'visits', v_visits
  );
END $$;
REVOKE ALL ON FUNCTION public.get_patient_portal(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_patient_portal(TEXT, TEXT) TO anon, authenticated;

-- A document download: returns {record_id, clinic_id} once the code, digits,
-- ownership and payment hold all pass. The server then renders the PDF.
CREATE OR REPLACE FUNCTION public.portal_document_access(p_code TEXT, p_last4 TEXT, p_record_id UUID)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_check JSONB := public.portal_verify(p_code, p_last4);
  v_row RECORD;
BEGIN
  IF v_check ? 'error' THEN RETURN v_check; END IF;
  SELECT r.id, r.clinic_id, r.record_type, a.release_docs_on_payment AND NOT a.is_paid AS locked INTO v_row
  FROM public.medical_records r JOIN public.appointments a ON a.id = r.appointment_id
  WHERE r.id = p_record_id AND r.patient_id = (v_check->>'patient_id')::uuid
    AND r.clinic_id = (v_check->>'clinic_id')::uuid
    AND public.portal_document_type(r.record_type) AND r.clinical_notes IS NOT NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'not_found'); END IF;
  IF v_row.locked THEN RETURN jsonb_build_object('error', 'unpaid'); END IF;
  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (v_row.clinic_id, NULL, 'medical_record.portal_downloaded', 'medical_records', v_row.id,
          jsonb_build_object('record_type', v_row.record_type, 'patient_id', v_check->>'patient_id'));
  RETURN jsonb_build_object('record_id', v_row.id, 'clinic_id', v_row.clinic_id);
END $$;
REVOKE ALL ON FUNCTION public.portal_document_access(TEXT, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.portal_document_access(TEXT, TEXT, UUID) TO anon, authenticated;

-- Before an upload: may this patient send a proof of payment for this visit?
CREATE OR REPLACE FUNCTION public.portal_payment_target(p_code TEXT, p_last4 TEXT, p_appointment_id UUID)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_check JSONB := public.portal_verify(p_code, p_last4);
  v_appt public.appointments%ROWTYPE;
BEGIN
  IF v_check ? 'error' THEN RETURN v_check; END IF;
  SELECT * INTO v_appt FROM public.appointments
  WHERE id = p_appointment_id AND patient_id = (v_check->>'patient_id')::uuid
    AND clinic_id = (v_check->>'clinic_id')::uuid;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'not_found'); END IF;
  IF v_appt.is_paid OR v_appt.status IN ('cancelled', 'no_show') THEN
    RETURN jsonb_build_object('error', 'not_allowed');
  END IF;
  RETURN jsonb_build_object('appointment_id', v_appt.id, 'clinic_id', v_appt.clinic_id,
                            'previous_path', v_appt.payment_proof_path);
END $$;
REVOKE ALL ON FUNCTION public.portal_payment_target(TEXT, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.portal_payment_target(TEXT, TEXT, UUID) TO anon, authenticated;

-- After the upload (service role): store the path and log it.
CREATE OR REPLACE FUNCTION public.record_payment_proof(p_appointment_id UUID, p_path TEXT)
RETURNS VOID LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_appt public.appointments%ROWTYPE;
BEGIN
  SELECT * INTO v_appt FROM public.appointments WHERE id = p_appointment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = '22023'; END IF;
  IF coalesce(p_path, '') NOT LIKE v_appt.clinic_id::text || '/' || v_appt.id::text || '/%' THEN
    RAISE EXCEPTION 'invalid_path' USING ERRCODE = '22023';
  END IF;
  UPDATE public.appointments SET payment_proof_path = p_path WHERE id = v_appt.id;
  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (v_appt.clinic_id, NULL, 'appointment.payment_proof_uploaded', 'appointments', v_appt.id,
          jsonb_build_object('patient_id', v_appt.patient_id));
END $$;
REVOKE ALL ON FUNCTION public.record_payment_proof(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_payment_proof(UUID, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 5. Staff: teleconsult settings and payment status (any clinic member)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_appointment_teleconsult(
  p_appointment_id UUID, p_consult_type TEXT, p_meeting_url TEXT, p_hold_documents BOOLEAN
) RETURNS public.appointments
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_appt public.appointments%ROWTYPE;
  v_url TEXT := nullif(btrim(coalesce(p_meeting_url, '')), '');
BEGIN
  SELECT * INTO v_appt FROM public.appointments WHERE id = p_appointment_id FOR UPDATE;
  IF NOT FOUND OR NOT public.is_clinic_member(v_appt.clinic_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_consult_type NOT IN ('in_person', 'teleconsult') THEN
    RAISE EXCEPTION 'invalid_type' USING ERRCODE = '22023';
  END IF;
  IF p_consult_type = 'in_person' THEN v_url := NULL; END IF;
  IF v_url IS NOT NULL AND (v_url !~ '^https://[^\s/?#]+\.[^\s/?#]+([/?#]\S*)?$' OR char_length(v_url) > 500) THEN
    RAISE EXCEPTION 'invalid_url' USING ERRCODE = '22023';
  END IF;

  UPDATE public.appointments
  SET consult_type = p_consult_type, meeting_url = v_url,
      release_docs_on_payment = coalesce(p_hold_documents, FALSE)
  WHERE id = v_appt.id
  RETURNING * INTO v_appt;
  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (v_appt.clinic_id, auth.uid(), 'appointment.teleconsult_updated', 'appointments', v_appt.id,
          jsonb_build_object('consult_type', p_consult_type, 'hold_documents', v_appt.release_docs_on_payment,
                             'patient_id', v_appt.patient_id));
  RETURN v_appt;
END $$;
REVOKE ALL ON FUNCTION public.set_appointment_teleconsult(UUID, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_appointment_teleconsult(UUID, TEXT, TEXT, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_appointment_paid(p_appointment_id UUID, p_paid BOOLEAN)
RETURNS public.appointments
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_appt public.appointments%ROWTYPE;
BEGIN
  SELECT * INTO v_appt FROM public.appointments WHERE id = p_appointment_id FOR UPDATE;
  IF NOT FOUND OR NOT public.is_clinic_member(v_appt.clinic_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  UPDATE public.appointments SET is_paid = coalesce(p_paid, FALSE) WHERE id = v_appt.id RETURNING * INTO v_appt;
  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (v_appt.clinic_id, auth.uid(),
          CASE WHEN v_appt.is_paid THEN 'appointment.marked_paid' ELSE 'appointment.marked_unpaid' END,
          'appointments', v_appt.id, jsonb_build_object('patient_id', v_appt.patient_id));
  RETURN v_appt;
END $$;
REVOKE ALL ON FUNCTION public.set_appointment_paid(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_appointment_paid(UUID, BOOLEAN) TO authenticated;

-- A fully paid visit bill marks the visit paid. Voiding it does not unmark:
-- staff decide that with Mark unpaid.
CREATE OR REPLACE FUNCTION public.visit_bill_marks_paid()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.voided_at IS NULL AND NEW.payment_method <> 'unpaid' AND NEW.paid_php >= NEW.patient_due_php THEN
    UPDATE public.appointments SET is_paid = TRUE WHERE id = NEW.appointment_id AND NOT is_paid;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.visit_bill_marks_paid() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_visit_bill_marks_paid ON public.visit_bills;
CREATE TRIGGER trg_visit_bill_marks_paid
  AFTER INSERT ON public.visit_bills
  FOR EACH ROW EXECUTE FUNCTION public.visit_bill_marks_paid();

-- -----------------------------------------------------------------------------
-- 6. payment-proofs bucket (service role only)
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('payment-proofs', 'payment-proofs', FALSE, 5242880, ARRAY['image/png', 'image/jpeg'])
ON CONFLICT (id) DO NOTHING;
