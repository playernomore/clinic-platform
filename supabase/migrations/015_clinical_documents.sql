-- =============================================================================
-- 015_clinical_documents.sql — e-Rx, Lab Request and Medical Certificate PDFs
-- with doctor credentials and QR verification.
--
--   * medical_records.record_type: + 'lab_request'.
--   * medical_records.cert_rest_days: rest days on a medical certificate.
--   * clinic_members.display_name: the doctor's name as printed.
--   * save_clinical_note(): + lab_request, + p_rest_days; a medical
--     certificate gets an unguessable cert_code for its QR.
--   * verify_medical_cert(slug, code): public (anon). Returns only what a
--     school or employer needs to trust the certificate: clinic, doctor + PRC,
--     masked patient initials, issue date and rest days (RA 10173).
--   * update_doctor_profile(): owners for anyone in the clinic, doctors for
--     themselves. update_clinic_rx_details(): owners.
--   * clinic-branding bucket: Rx logo and doctor signatures. Private, no
--     policies: the server reads and writes it with the service role after
--     checking the role, so a signature image is never directly downloadable.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Columns
-- -----------------------------------------------------------------------------
ALTER TABLE public.medical_records DROP CONSTRAINT IF EXISTS medical_records_record_type_check;
ALTER TABLE public.medical_records ADD CONSTRAINT medical_records_record_type_check
  CHECK (record_type IN ('soap_note', 'lab_result', 'imaging', 'prescription', 'medical_cert', 'lab_request'));

ALTER TABLE public.medical_records ADD COLUMN IF NOT EXISTS cert_rest_days INT;
DO $$ BEGIN
  ALTER TABLE public.medical_records ADD CONSTRAINT medical_records_rest_days_check
    CHECK (cert_rest_days IS NULL OR cert_rest_days BETWEEN 0 AND 365);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE public.clinic_members ADD COLUMN IF NOT EXISTS display_name TEXT;
DO $$ BEGIN
  ALTER TABLE public.clinic_members ADD CONSTRAINT clinic_members_display_name_check
    CHECK (char_length(display_name) <= 120);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- -----------------------------------------------------------------------------
-- 2. save_clinical_note(): + lab requests, rest days and the cert code
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.save_clinical_note(UUID, TEXT, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.save_clinical_note(
  p_appointment_id UUID,
  p_record_type TEXT,
  p_title TEXT,
  p_notes TEXT,
  p_rest_days INT DEFAULT NULL
)
RETURNS public.medical_records
LANGUAGE plpgsql SECURITY DEFINER VOLATILE
SET search_path = public
AS $$
DECLARE
  v_appt public.appointments;
  v_title TEXT := btrim(regexp_replace(coalesce(p_title, ''), '\s+', ' ', 'g'));
  v_notes TEXT := btrim(coalesce(p_notes, ''));
  v_code TEXT;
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
  IF p_record_type NOT IN ('soap_note', 'prescription', 'medical_cert', 'lab_request') THEN
    RAISE EXCEPTION 'invalid_type' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_title) < 1 OR char_length(v_title) > 160 THEN
    RAISE EXCEPTION 'invalid_title' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_notes) < 1 OR char_length(v_notes) > 20000 THEN
    RAISE EXCEPTION 'invalid_notes' USING ERRCODE = '22023';
  END IF;
  IF p_rest_days IS NOT NULL AND (p_record_type <> 'medical_cert' OR p_rest_days < 0 OR p_rest_days > 365) THEN
    RAISE EXCEPTION 'invalid_rest_days' USING ERRCODE = '22023';
  END IF;

  IF p_record_type = 'medical_cert' THEN
    -- 12 characters from an unambiguous alphabet: about 60 bits, not guessable.
    SELECT string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + (get_byte(b, i) % 32), 1), '')
    INTO v_code
    FROM (SELECT sha256(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid())) AS b) r, generate_series(0, 11) AS i;
  END IF;

  INSERT INTO public.medical_records (
    clinic_id, patient_id, appointment_id, record_type, title, clinical_notes, uploaded_by, cert_code, cert_rest_days
  ) VALUES (
    v_appt.clinic_id, v_appt.patient_id, v_appt.id, p_record_type, v_title, v_notes, auth.uid(), v_code,
    CASE WHEN p_record_type = 'medical_cert' THEN p_rest_days END
  )
  RETURNING * INTO v_record;

  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (v_appt.clinic_id, auth.uid(), 'medical_record.written', 'medical_records', v_record.id,
          jsonb_build_object('record_type', p_record_type, 'appointment_id', v_appt.id, 'patient_id', v_appt.patient_id));

  RETURN v_record;
END;
$$;
REVOKE ALL ON FUNCTION public.save_clinical_note(UUID, TEXT, TEXT, TEXT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_clinical_note(UUID, TEXT, TEXT, TEXT, INT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 3. Public certificate verification (QR)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mask_initials(p_name TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(string_agg(upper(left(part, 1)) || '.', ' ' ORDER BY n), '')
  FROM regexp_split_to_table(btrim(coalesce(p_name, '')), '\s+') WITH ORDINALITY AS t(part, n)
  WHERE part <> '' AND part !~ '^[[:punct:]]+$';
$$;

CREATE OR REPLACE FUNCTION public.verify_medical_cert(p_slug TEXT, p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public AS $$
DECLARE
  v_code TEXT := upper(btrim(coalesce(p_code, '')));
  v_row RECORD;
BEGIN
  IF v_code !~ '^[A-Z0-9]{12}$' THEN RETURN jsonb_build_object('valid', FALSE); END IF;

  SELECT c.name AS clinic_name, c.slug, r.created_at, r.cert_rest_days, p.full_name,
         coalesce(nullif(m.display_name, ''), a.requested_doctor) AS doctor_name,
         m.prc_number, m.specialty
  INTO v_row
  FROM public.medical_records r
  JOIN public.clinics c ON c.id = r.clinic_id
  JOIN public.patients p ON p.id = r.patient_id
  LEFT JOIN public.appointments a ON a.id = r.appointment_id
  LEFT JOIN public.clinic_members m ON m.clinic_id = r.clinic_id AND m.user_id = r.uploaded_by
  WHERE r.cert_code = v_code AND r.record_type = 'medical_cert' AND c.slug = lower(btrim(coalesce(p_slug, '')));

  IF NOT FOUND THEN RETURN jsonb_build_object('valid', FALSE); END IF;

  RETURN jsonb_build_object(
    'valid', TRUE,
    'clinic_name', v_row.clinic_name,
    'doctor_name', v_row.doctor_name,
    'prc_number', v_row.prc_number,
    'specialty', v_row.specialty,
    'patient_initials', public.mask_initials(v_row.full_name),
    'issued_on', (v_row.created_at AT TIME ZONE 'Asia/Manila')::date,
    'rest_days', v_row.cert_rest_days
  );
END;
$$;
REVOKE ALL ON FUNCTION public.verify_medical_cert(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_medical_cert(TEXT, TEXT) TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. Doctor credentials and Rx letterhead
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_doctor_profile(
  p_member_id UUID,
  p_display_name TEXT,
  p_prc_number TEXT,
  p_ptr_number TEXT,
  p_s2_number TEXT,
  p_specialty TEXT
) RETURNS public.clinic_members
LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
DECLARE
  v_member public.clinic_members;
  v_clean TEXT[];
BEGIN
  SELECT * INTO v_member FROM public.clinic_members WHERE id = p_member_id;
  IF NOT FOUND OR NOT (
    public.is_clinic_owner(v_member.clinic_id)
    OR (v_member.user_id = auth.uid() AND v_member.is_active AND v_member.role = 'doctor')
  ) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_clean := ARRAY[
    nullif(btrim(coalesce(p_display_name, '')), ''),
    nullif(btrim(coalesce(p_prc_number, '')), ''),
    nullif(btrim(coalesce(p_ptr_number, '')), ''),
    nullif(btrim(coalesce(p_s2_number, '')), ''),
    nullif(btrim(coalesce(p_specialty, '')), '')
  ];
  IF char_length(v_clean[1]) > 120 OR char_length(v_clean[2]) > 20 OR char_length(v_clean[3]) > 30
     OR char_length(v_clean[4]) > 30 OR char_length(v_clean[5]) > 80 THEN
    RAISE EXCEPTION 'too_long' USING ERRCODE = '22023';
  END IF;
  IF v_clean[2] IS NOT NULL AND v_clean[2] !~ '^[0-9]{4,10}$' THEN
    RAISE EXCEPTION 'invalid_prc' USING ERRCODE = '22023';
  END IF;

  UPDATE public.clinic_members SET
    display_name = v_clean[1], prc_number = v_clean[2], ptr_number = v_clean[3],
    s2_number = v_clean[4], specialty = v_clean[5]
  WHERE id = p_member_id
  RETURNING * INTO v_member;

  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (v_member.clinic_id, auth.uid(), 'member.credentials_updated', 'clinic_members', v_member.id, '{}'::jsonb);
  RETURN v_member;
END;
$$;
REVOKE ALL ON FUNCTION public.update_doctor_profile(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_doctor_profile(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_clinic_rx_details(p_clinic_id UUID, p_address TEXT, p_phone TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
DECLARE
  v_address TEXT := nullif(btrim(coalesce(p_address, '')), '');
  v_phone TEXT := nullif(btrim(coalesce(p_phone, '')), '');
BEGIN
  IF NOT public.is_clinic_owner(p_clinic_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF char_length(v_address) > 300 OR char_length(v_phone) > 60 THEN
    RAISE EXCEPTION 'too_long' USING ERRCODE = '22023';
  END IF;
  UPDATE public.clinics SET clinic_address = v_address, clinic_phone = v_phone WHERE id = p_clinic_id;
  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (p_clinic_id, auth.uid(), 'clinic.rx_details_updated', 'clinics', p_clinic_id, '{}'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.update_clinic_rx_details(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_clinic_rx_details(UUID, TEXT, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. clinic-branding bucket (service role only)
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('clinic-branding', 'clinic-branding', FALSE, 2097152, ARRAY['image/png', 'image/jpeg'])
ON CONFLICT (id) DO NOTHING;
