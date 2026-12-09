-- =============================================================================
-- 020: Done-For-You fulfillment.
--
--   * admin_import_patients(): the VELTY team's CSV import of a clinic's paper
--     records (Paper-to-Cloud Patient Encoding). Each row is checked; a dry
--     run reports what would happen. Rows that match an existing patient
--     (same name and the same mobile or birth date) are skipped, never merged.
--   * admin_import_medicines(): opening dispensary stock and prices from a CSV,
--     with the same rules as dispensary_receive_stock() (018).
--   * set_clinic_privacy_contact(): owners keep the Data Protection Officer's
--     name and contact for the printable RA 10173 Privacy Notice and DPA.
--   Imports are service role only (the /admin control center). Every write is
--   audited. Idempotent: safe to run twice.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Patients
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_import_patients(
  p_clinic_id UUID,
  p_rows JSONB,
  p_dry_run BOOLEAN DEFAULT TRUE,
  p_actor UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_row JSONB;
  v_i INT := 0;
  v_name TEXT;
  v_key TEXT;
  v_mobile_raw TEXT;
  v_mobile TEXT;
  v_birth_raw TEXT;
  v_birth DATE;
  v_sex TEXT;
  v_id_no TEXT;
  v_notes TEXT;
  v_today DATE := (NOW() AT TIME ZONE 'Asia/Manila')::date;
  v_errors JSONB := '[]'::jsonb;
  v_inserted INT := 0;
  v_skipped INT := 0;
  v_seen TEXT[] := '{}';
  v_err TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.clinics WHERE id = p_clinic_id) THEN RAISE EXCEPTION 'not_found'; END IF;
  IF jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'invalid_rows';
  END IF;

  FOR v_row IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    v_i := v_i + 1;
    v_err := NULL;
    v_name := btrim(regexp_replace(coalesce(v_row->>'full_name', ''), '\s+', ' ', 'g'));
    v_mobile_raw := nullif(btrim(coalesce(v_row->>'mobile', '')), '');
    v_mobile := public.normalize_ph_mobile(v_mobile_raw);
    v_birth_raw := nullif(btrim(coalesce(v_row->>'birth_date', '')), '');
    v_sex := upper(left(nullif(btrim(coalesce(v_row->>'sex', '')), ''), 1));
    v_id_no := nullif(btrim(coalesce(v_row->>'senior_pwd_id', '')), '');
    v_notes := nullif(btrim(coalesce(v_row->>'notes', '')), '');
    v_birth := NULL;

    IF char_length(v_name) NOT BETWEEN 2 AND 120 THEN v_err := 'name';
    ELSIF v_mobile_raw IS NOT NULL AND v_mobile IS NULL THEN v_err := 'mobile';
    ELSIF v_sex IS NOT NULL AND v_sex NOT IN ('M', 'F') THEN v_err := 'sex';
    ELSIF char_length(v_id_no) > 40 OR char_length(v_notes) > 1000 THEN v_err := 'too_long';
    ELSIF v_birth_raw IS NOT NULL THEN
      IF v_birth_raw !~ '^\d{4}-\d{2}-\d{2}$' THEN v_err := 'birth_date';
      ELSE
        BEGIN
          v_birth := v_birth_raw::date;
        EXCEPTION WHEN others THEN v_err := 'birth_date';
        END;
        IF v_err IS NULL AND (v_birth < DATE '1900-01-01' OR v_birth > v_today) THEN v_err := 'birth_date'; END IF;
      END IF;
    END IF;

    IF v_err IS NOT NULL THEN
      v_errors := v_errors || jsonb_build_object('row', v_i, 'error', v_err);
      CONTINUE;
    END IF;

    -- Same rule inside the file: same name and the same mobile or birth date.
    v_key := public.normalize_person_name(v_name);
    IF (v_mobile IS NOT NULL AND v_key || '|m|' || v_mobile = ANY (v_seen))
      OR (v_birth IS NOT NULL AND v_key || '|b|' || v_birth::text = ANY (v_seen))
      OR EXISTS (
      SELECT 1 FROM public.patients p
      WHERE p.clinic_id = p_clinic_id
        AND public.normalize_person_name(p.full_name) = public.normalize_person_name(v_name)
        AND ((v_mobile IS NOT NULL AND p.mobile_number = v_mobile) OR (v_birth IS NOT NULL AND p.birth_date = v_birth))
    ) THEN
      v_skipped := v_skipped + 1;
      CONTINUE;
    END IF;
    IF v_mobile IS NOT NULL THEN v_seen := v_seen || (v_key || '|m|' || v_mobile); END IF;
    IF v_birth IS NOT NULL THEN v_seen := v_seen || (v_key || '|b|' || v_birth::text); END IF;

    IF NOT p_dry_run THEN
      INSERT INTO public.patients (clinic_id, full_name, birth_date, sex, mobile_number, senior_pwd_id, notes)
      VALUES (p_clinic_id, v_name, v_birth, v_sex, v_mobile, v_id_no, v_notes);
    END IF;
    v_inserted := v_inserted + 1;
  END LOOP;

  IF NOT p_dry_run AND v_inserted > 0 THEN
    INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
    VALUES (p_clinic_id, p_actor, 'admin.patients_imported', 'patients', NULL,
            jsonb_build_object('inserted', v_inserted, 'skipped', v_skipped, 'errors', jsonb_array_length(v_errors)));
  END IF;
  RETURN jsonb_build_object('dry_run', p_dry_run, 'rows', v_i, 'inserted', v_inserted, 'skipped', v_skipped, 'errors', v_errors);
END $$;
REVOKE ALL ON FUNCTION public.admin_import_patients(UUID, JSONB, BOOLEAN, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_import_patients(UUID, JSONB, BOOLEAN, UUID) TO service_role;

-- -----------------------------------------------------------------------------
-- 2. Medicine stock and price list
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_import_medicines(
  p_clinic_id UUID,
  p_rows JSONB,
  p_dry_run BOOLEAN DEFAULT TRUE,
  p_actor UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_row JSONB;
  v_i INT := 0;
  v_name TEXT;
  v_generic TEXT;
  v_lot TEXT;
  v_expiry DATE;
  v_boxes INT;
  v_per_box INT;
  v_price NUMERIC;
  v_eligible BOOLEAN;
  v_flag TEXT;
  v_today DATE := (NOW() AT TIME ZONE 'Asia/Manila')::date;
  v_errors JSONB := '[]'::jsonb;
  v_inserted INT := 0;
  v_err TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.clinics WHERE id = p_clinic_id) THEN RAISE EXCEPTION 'not_found'; END IF;
  IF NOT public.clinic_has_dispensary(p_clinic_id) THEN RAISE EXCEPTION 'addon_required'; END IF;
  IF jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'invalid_rows';
  END IF;

  FOR v_row IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    v_i := v_i + 1;
    v_err := NULL;
    v_name := btrim(regexp_replace(coalesce(v_row->>'medicine_name', ''), '\s+', ' ', 'g'));
    v_generic := nullif(btrim(coalesce(v_row->>'generic_name', '')), '');
    v_lot := nullif(btrim(coalesce(v_row->>'lot_number', '')), '');
    v_flag := lower(btrim(coalesce(v_row->>'senior_pwd_eligible', '')));
    v_expiry := NULL; v_boxes := NULL; v_per_box := NULL; v_price := NULL;

    BEGIN
      IF coalesce(v_row->>'expiry_date', '') ~ '^\d{4}-\d{2}-\d{2}$' THEN v_expiry := (v_row->>'expiry_date')::date; END IF;
      IF coalesce(v_row->>'boxes', '') ~ '^\d{1,5}$' THEN v_boxes := (v_row->>'boxes')::int; END IF;
      IF coalesce(v_row->>'tablets_per_box', '') ~ '^\d{1,5}$' THEN v_per_box := (v_row->>'tablets_per_box')::int; END IF;
      IF coalesce(v_row->>'price_per_tablet', '') ~ '^\d{1,7}(\.\d{1,2})?$' THEN v_price := (v_row->>'price_per_tablet')::numeric; END IF;
    EXCEPTION WHEN others THEN v_err := 'format';
    END;

    IF v_err IS NOT NULL THEN NULL;
    ELSIF char_length(v_name) NOT BETWEEN 1 AND 120 THEN v_err := 'name';
    ELSIF char_length(v_generic) > 120 OR char_length(v_lot) > 60 THEN v_err := 'too_long';
    ELSIF v_expiry IS NULL OR v_expiry <= v_today THEN v_err := 'expiry';
    ELSIF v_boxes IS NULL OR v_boxes NOT BETWEEN 1 AND 10000 OR v_per_box IS NULL OR v_per_box NOT BETWEEN 1 AND 10000 THEN v_err := 'quantity';
    ELSIF v_price IS NULL THEN v_err := 'price';
    ELSIF v_flag NOT IN ('', 'yes', 'no', 'y', 'n', 'true', 'false', '1', '0') THEN v_err := 'eligible';
    END IF;

    IF v_err IS NOT NULL THEN
      v_errors := v_errors || jsonb_build_object('row', v_i, 'error', v_err);
      CONTINUE;
    END IF;
    v_eligible := v_flag NOT IN ('no', 'n', 'false', '0');

    IF NOT p_dry_run THEN
      INSERT INTO public.dispensary_batches
        (clinic_id, medicine_name, generic_name, lot_number, expiry_date, boxes_in_stock, tablets_per_box,
         loose_tablets, price_per_tablet, is_vat_exempt_eligible)
      VALUES (p_clinic_id, v_name, v_generic, v_lot, v_expiry, v_boxes, v_per_box, 0, round(v_price, 2), v_eligible);
    END IF;
    v_inserted := v_inserted + 1;
  END LOOP;

  IF NOT p_dry_run AND v_inserted > 0 THEN
    INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
    VALUES (p_clinic_id, p_actor, 'admin.medicines_imported', 'dispensary_batches', NULL,
            jsonb_build_object('inserted', v_inserted, 'errors', jsonb_array_length(v_errors)));
  END IF;
  RETURN jsonb_build_object('dry_run', p_dry_run, 'rows', v_i, 'inserted', v_inserted, 'skipped', 0, 'errors', v_errors);
END $$;
REVOKE ALL ON FUNCTION public.admin_import_medicines(UUID, JSONB, BOOLEAN, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_import_medicines(UUID, JSONB, BOOLEAN, UUID) TO service_role;

-- -----------------------------------------------------------------------------
-- 3. Privacy contact (Data Protection Officer) for the printable kit
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_clinic_privacy_contact(
  p_clinic_id UUID,
  p_dpo_name TEXT,
  p_dpo_email TEXT,
  p_dpo_phone TEXT
) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_name TEXT := nullif(btrim(coalesce(p_dpo_name, '')), '');
  v_email TEXT := lower(nullif(btrim(coalesce(p_dpo_email, '')), ''));
  v_phone TEXT := nullif(btrim(coalesce(p_dpo_phone, '')), '');
  v_privacy JSONB;
BEGIN
  IF NOT public.is_clinic_owner(p_clinic_id) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF v_name IS NULL OR char_length(v_name) > 120 THEN RAISE EXCEPTION 'invalid_name' USING ERRCODE = '22023'; END IF;
  IF v_email IS NOT NULL AND (char_length(v_email) > 254 OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') THEN
    RAISE EXCEPTION 'invalid_email' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_phone) > 40 THEN RAISE EXCEPTION 'invalid_phone' USING ERRCODE = '22023'; END IF;
  IF v_email IS NULL AND v_phone IS NULL THEN RAISE EXCEPTION 'contact_required' USING ERRCODE = '22023'; END IF;

  v_privacy := jsonb_strip_nulls(jsonb_build_object('dpoName', v_name, 'dpoEmail', v_email, 'dpoPhone', v_phone));
  UPDATE public.clinics
  SET theme_config = jsonb_set(coalesce(theme_config, '{}'::jsonb), '{privacy}', v_privacy, true)
  WHERE id = p_clinic_id;
  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (p_clinic_id, auth.uid(), 'privacy.contact_updated', 'clinics', p_clinic_id, '{}'::jsonb);
  RETURN v_privacy;
END $$;
REVOKE ALL ON FUNCTION public.set_clinic_privacy_contact(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_clinic_privacy_contact(UUID, TEXT, TEXT, TEXT) TO authenticated;
