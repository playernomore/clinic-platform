-- 009: Billing log (paid add-on on top of any package) and add-on pricing.
--
--   * Add-ons are sold on top of every package, Package C included
--     (2026-12-06). clinic_has_reports() now reads the flag only; Package C
--     clinics that already had Reports keep it (flag switched on here).
--   * clinics.billing_addon_enabled: set by the platform admin.
--   * clinics.billing_vat_registered: owner setting. VAT-registered clinics
--     also give Senior/PWD patients the 12% VAT exemption.
--   * visit_bills: one live bill per appointment. Corrections are
--     "void and rebill", so the old row stays for the audit trail.
--   * record_visit_bill(): the server computes the Senior/PWD 20% discount
--     (never typed by staff) on the patient's share AFTER HMO coverage, and
--     keeps appointments.fee_php in step so Reports show billed amounts.
--   * void_visit_bill(), set_hmo_claim_status(), set_billing_vat_registered().
--   Members of the clinic (owner, doctor, secretary) read and write bills;
--   writes only go through these functions.

ALTER TABLE public.clinics
  ADD COLUMN IF NOT EXISTS billing_addon_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS billing_vat_registered BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE public.clinics SET reports_addon_enabled = TRUE WHERE plan_tier = 'C' AND NOT reports_addon_enabled;

CREATE OR REPLACE FUNCTION public.clinic_has_reports(target_clinic_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.clinics WHERE id = target_clinic_id AND reports_addon_enabled);
$$;

CREATE OR REPLACE FUNCTION public.clinic_has_billing(target_clinic_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.clinics WHERE id = target_clinic_id AND billing_addon_enabled);
$$;
GRANT EXECUTE ON FUNCTION public.clinic_has_billing(UUID) TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.visit_bills (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  appointment_id UUID NOT NULL REFERENCES public.appointments(id) ON DELETE CASCADE,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  gross_php NUMERIC(10,2) NOT NULL CHECK (gross_php >= 0 AND gross_php <= 1000000),
  hmo_provider TEXT CHECK (char_length(hmo_provider) <= 80),
  hmo_loa_code TEXT CHECK (char_length(hmo_loa_code) <= 60),
  hmo_covered_php NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (hmo_covered_php >= 0),
  senior_pwd_id TEXT CHECK (char_length(senior_pwd_id) <= 40),
  vat_exempt_php NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (vat_exempt_php >= 0),
  discount_php NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (discount_php >= 0),
  patient_due_php NUMERIC(10,2) NOT NULL CHECK (patient_due_php >= 0),
  paid_php NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (paid_php >= 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'ewallet', 'card', 'hmo', 'mixed', 'unpaid')),
  or_number TEXT CHECK (char_length(or_number) <= 40),
  hmo_claim_status TEXT CHECK (hmo_claim_status IN ('pending', 'submitted', 'paid', 'denied')),
  hmo_submitted_on DATE,
  hmo_settled_on DATE,
  voided_at TIMESTAMPTZ,
  void_reason TEXT CHECK (char_length(void_reason) <= 200),
  voided_by UUID REFERENCES auth.users(id),
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (hmo_covered_php <= gross_php),
  CHECK ((hmo_covered_php > 0) = (hmo_claim_status IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_visit_bills_live
  ON public.visit_bills(appointment_id) WHERE voided_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_visit_bills_clinic_created
  ON public.visit_bills(clinic_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_visit_bills_claims
  ON public.visit_bills(clinic_id, hmo_claim_status) WHERE voided_at IS NULL AND hmo_claim_status IS NOT NULL;

ALTER TABLE public.visit_bills ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members read clinic bills" ON public.visit_bills;
CREATE POLICY "Members read clinic bills" ON public.visit_bills
  FOR SELECT TO authenticated
  USING (public.is_clinic_member(clinic_id) AND public.clinic_has_billing(clinic_id));
-- No INSERT/UPDATE/DELETE policies: writes go through the functions below.

-- The discount math, in one place. Rounded to centavos.
--   share = gross - hmo
--   Senior/PWD, VAT-registered: base = share / 1.12, vat_exempt = share - base
--   Senior/PWD: discount = 20% of base (or of share); due = base - discount
CREATE OR REPLACE FUNCTION public.compute_visit_bill(
  p_gross NUMERIC, p_hmo NUMERIC, p_senior BOOLEAN, p_vat_registered BOOLEAN
) RETURNS TABLE (vat_exempt NUMERIC, discount NUMERIC, due NUMERIC)
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  v_share NUMERIC := round(p_gross - coalesce(p_hmo, 0), 2);
  v_base NUMERIC := v_share;
BEGIN
  vat_exempt := 0; discount := 0;
  IF p_senior THEN
    IF p_vat_registered THEN
      v_base := round(v_share / 1.12, 2);
      vat_exempt := v_share - v_base;
    END IF;
    discount := round(v_base * 0.20, 2);
  END IF;
  due := v_base - discount;
  RETURN NEXT;
END;
$$;
GRANT EXECUTE ON FUNCTION public.compute_visit_bill(NUMERIC, NUMERIC, BOOLEAN, BOOLEAN) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.record_visit_bill(
  p_appointment_id UUID,
  p_gross_php NUMERIC,
  p_payment_method TEXT,
  p_paid_php NUMERIC DEFAULT NULL,
  p_or_number TEXT DEFAULT NULL,
  p_hmo_provider TEXT DEFAULT NULL,
  p_hmo_loa_code TEXT DEFAULT NULL,
  p_hmo_covered_php NUMERIC DEFAULT 0,
  p_senior_pwd_id TEXT DEFAULT NULL
) RETURNS public.visit_bills
LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
DECLARE
  v_appt public.appointments;
  v_patient public.patients;
  v_vat BOOLEAN;
  v_hmo NUMERIC := round(coalesce(p_hmo_covered_php, 0), 2);
  v_gross NUMERIC := round(p_gross_php, 2);
  v_provider TEXT := nullif(btrim(coalesce(p_hmo_provider, '')), '');
  v_loa TEXT := nullif(btrim(coalesce(p_hmo_loa_code, '')), '');
  v_or TEXT := nullif(btrim(coalesce(p_or_number, '')), '');
  v_senior_id TEXT;
  v_calc RECORD;
  v_paid NUMERIC;
  v_bill public.visit_bills;
BEGIN
  SELECT * INTO v_appt FROM public.appointments WHERE id = p_appointment_id;
  IF NOT FOUND OR NOT public.is_clinic_member(v_appt.clinic_id) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = '22023';
  END IF;
  IF NOT public.clinic_has_billing(v_appt.clinic_id) THEN
    RAISE EXCEPTION 'addon_required' USING ERRCODE = '22023';
  END IF;
  IF v_appt.status NOT IN ('waiting', 'in_consult', 'completed') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = '22023';
  END IF;
  IF v_gross IS NULL OR v_gross < 0 OR v_gross > 1000000 THEN
    RAISE EXCEPTION 'invalid_amount' USING ERRCODE = '22023';
  END IF;
  IF v_hmo < 0 OR v_hmo > v_gross THEN
    RAISE EXCEPTION 'invalid_hmo_amount' USING ERRCODE = '22023';
  END IF;
  IF v_hmo > 0 AND v_provider IS NULL THEN
    RAISE EXCEPTION 'hmo_provider_required' USING ERRCODE = '22023';
  END IF;
  IF p_payment_method IS NULL OR p_payment_method NOT IN ('cash', 'ewallet', 'card', 'hmo', 'mixed', 'unpaid') THEN
    RAISE EXCEPTION 'invalid_method' USING ERRCODE = '22023';
  END IF;
  IF char_length(coalesce(v_provider, '')) > 80 OR char_length(coalesce(v_loa, '')) > 60
     OR char_length(coalesce(v_or, '')) > 40 THEN
    RAISE EXCEPTION 'invalid_text' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.visit_bills WHERE appointment_id = v_appt.id AND voided_at IS NULL) THEN
    RAISE EXCEPTION 'already_billed' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_patient FROM public.patients WHERE id = v_appt.patient_id;
  v_senior_id := left(nullif(btrim(coalesce(p_senior_pwd_id, v_patient.senior_pwd_id, '')), ''), 40);
  SELECT billing_vat_registered INTO v_vat FROM public.clinics WHERE id = v_appt.clinic_id;
  SELECT * INTO v_calc FROM public.compute_visit_bill(v_gross, v_hmo, v_senior_id IS NOT NULL, v_vat);

  v_paid := CASE
    WHEN p_payment_method = 'unpaid' THEN 0
    WHEN p_paid_php IS NULL THEN v_calc.due
    ELSE round(p_paid_php, 2) END;
  IF v_paid < 0 OR v_paid > v_calc.due THEN
    RAISE EXCEPTION 'invalid_paid' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.visit_bills (
    clinic_id, appointment_id, patient_id, gross_php, hmo_provider, hmo_loa_code, hmo_covered_php,
    senior_pwd_id, vat_exempt_php, discount_php, patient_due_php, paid_php, payment_method, or_number,
    hmo_claim_status, created_by
  ) VALUES (
    v_appt.clinic_id, v_appt.id, v_appt.patient_id, v_gross, v_provider, v_loa, v_hmo,
    v_senior_id, v_calc.vat_exempt, v_calc.discount, v_calc.due, v_paid, p_payment_method, v_or,
    CASE WHEN v_hmo > 0 THEN 'pending' END, auth.uid()
  ) RETURNING * INTO v_bill;

  -- Reports read fee_php: the amount actually billed (HMO share + patient due).
  UPDATE public.appointments SET fee_php = v_hmo + v_calc.due,
    hmo_provider = coalesce(v_provider, hmo_provider)
  WHERE id = v_appt.id;

  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (v_appt.clinic_id, auth.uid(), 'billing.recorded', 'appointments', v_appt.id,
          jsonb_build_object('bill_id', v_bill.id, 'gross_php', v_gross, 'discount_php', v_calc.discount,
                             'hmo_covered_php', v_hmo, 'senior_pwd', v_senior_id IS NOT NULL));
  RETURN v_bill;
END;
$$;
REVOKE ALL ON FUNCTION public.record_visit_bill(UUID, NUMERIC, TEXT, NUMERIC, TEXT, TEXT, TEXT, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_visit_bill(UUID, NUMERIC, TEXT, NUMERIC, TEXT, TEXT, TEXT, NUMERIC, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.void_visit_bill(p_bill_id UUID, p_reason TEXT)
RETURNS public.visit_bills
LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
DECLARE
  v_bill public.visit_bills;
  v_reason TEXT := btrim(regexp_replace(coalesce(p_reason, ''), '\s+', ' ', 'g'));
BEGIN
  SELECT * INTO v_bill FROM public.visit_bills WHERE id = p_bill_id FOR UPDATE;
  IF NOT FOUND OR NOT public.is_clinic_member(v_bill.clinic_id) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = '22023';
  END IF;
  IF NOT public.clinic_has_billing(v_bill.clinic_id) THEN
    RAISE EXCEPTION 'addon_required' USING ERRCODE = '22023';
  END IF;
  IF v_bill.voided_at IS NOT NULL THEN RAISE EXCEPTION 'already_voided' USING ERRCODE = '22023'; END IF;
  IF char_length(v_reason) < 3 OR char_length(v_reason) > 200 THEN
    RAISE EXCEPTION 'invalid_reason' USING ERRCODE = '22023';
  END IF;

  UPDATE public.visit_bills SET voided_at = now(), void_reason = v_reason, voided_by = auth.uid()
  WHERE id = v_bill.id RETURNING * INTO v_bill;
  UPDATE public.appointments SET fee_php = NULL WHERE id = v_bill.appointment_id;

  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (v_bill.clinic_id, auth.uid(), 'billing.voided', 'appointments', v_bill.appointment_id,
          jsonb_build_object('bill_id', v_bill.id));
  RETURN v_bill;
END;
$$;
REVOKE ALL ON FUNCTION public.void_visit_bill(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.void_visit_bill(UUID, TEXT) TO authenticated;

-- Bulk claim update for one clinic's live HMO bills. Returns how many changed.
CREATE OR REPLACE FUNCTION public.set_hmo_claim_status(
  p_clinic_id UUID, p_bill_ids UUID[], p_status TEXT, p_on DATE DEFAULT NULL
) RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
DECLARE
  v_on DATE := coalesce(p_on, (now() AT TIME ZONE 'Asia/Manila')::date);
  v_count INT;
BEGIN
  IF NOT public.is_clinic_member(p_clinic_id) THEN RAISE EXCEPTION 'not_found' USING ERRCODE = '22023'; END IF;
  IF NOT public.clinic_has_billing(p_clinic_id) THEN RAISE EXCEPTION 'addon_required' USING ERRCODE = '22023'; END IF;
  IF p_status NOT IN ('pending', 'submitted', 'paid', 'denied') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = '22023';
  END IF;
  IF p_bill_ids IS NULL OR cardinality(p_bill_ids) = 0 OR cardinality(p_bill_ids) > 500 THEN
    RAISE EXCEPTION 'invalid_selection' USING ERRCODE = '22023';
  END IF;

  UPDATE public.visit_bills SET
    hmo_claim_status = p_status,
    hmo_submitted_on = CASE
      WHEN p_status = 'pending' THEN NULL
      WHEN p_status = 'submitted' THEN v_on
      ELSE coalesce(hmo_submitted_on, v_on) END,
    hmo_settled_on = CASE WHEN p_status IN ('paid', 'denied') THEN v_on END
  WHERE clinic_id = p_clinic_id AND id = ANY (p_bill_ids)
    AND voided_at IS NULL AND hmo_claim_status IS NOT NULL;
  GET DIAGNOSTICS v_count = ROW_COUNT;

  IF v_count > 0 THEN
    INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
    VALUES (p_clinic_id, auth.uid(), 'billing.claims_updated', 'clinics', p_clinic_id,
            jsonb_build_object('status', p_status, 'count', v_count, 'on', v_on));
  END IF;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.set_hmo_claim_status(UUID, UUID[], TEXT, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_hmo_claim_status(UUID, UUID[], TEXT, DATE) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_billing_vat_registered(p_clinic_id UUID, p_enabled BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
BEGIN
  IF NOT public.is_clinic_owner(p_clinic_id) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '22023'; END IF;
  UPDATE public.clinics SET billing_vat_registered = coalesce(p_enabled, false) WHERE id = p_clinic_id;
  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (p_clinic_id, auth.uid(), 'billing.vat_setting_changed', 'clinics', p_clinic_id,
          jsonb_build_object('vat_registered', coalesce(p_enabled, false)));
END;
$$;
REVOKE ALL ON FUNCTION public.set_billing_vat_registered(UUID, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_billing_vat_registered(UUID, BOOLEAN) TO authenticated;
