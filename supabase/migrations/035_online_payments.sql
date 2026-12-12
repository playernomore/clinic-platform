-- =============================================================================
-- 035: Online payments add-on: patients pay their bills online, straight to the
-- clinic's OWN PayMongo account. VELTY never holds the money.
--
--   * Catalog: addon_online_payments (PHP 490/mo) and service_payment_setup
--     (Done-for-you payment setup, PHP 1,500 one-time). clinics.has_online_payments
--     is switched by apply_clinic_upgrade() / remove_clinic_addon(), like Billing.
--   * clinic_payment_accounts: the owner's PayMongo keys. The secret key and the
--     webhook secret are encrypted by the app (AES-256-GCM, PAYMENT_KEYS_KEY)
--     before they get here; only the last 4 characters are kept readable.
--     Service role only: no member can read this table, not even the owner.
--   * bill_payment_links: one PayMongo Checkout per "Pay online" link for a visit
--     bill. Members read their clinic's links (Billing on); writes are service role.
--   * visit_bills.payment_method gains 'online'. record_online_bill_payment()
--     (service role, called by the clinic's webhook after reading the session back
--     from PayMongo) adds the payment to the bill once, and marks the visit paid
--     when nothing is left to pay.
--   Idempotent: safe to run twice.
-- =============================================================================

INSERT INTO public.upgrade_catalog (code, name, billing_type, price_php, sort_order) VALUES
  ('addon_online_payments', 'Online payments', 'recurring', 490, 100),
  ('service_payment_setup', 'Done-for-you payment setup', 'one_time', 1500, 160)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name, billing_type = EXCLUDED.billing_type,
  price_php = EXCLUDED.price_php, sort_order = EXCLUDED.sort_order;

ALTER TABLE public.clinics
  ADD COLUMN IF NOT EXISTS has_online_payments BOOLEAN NOT NULL DEFAULT FALSE;

-- -----------------------------------------------------------------------------
-- The clinic's own PayMongo account (service role only)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.clinic_payment_accounts (
  clinic_id UUID PRIMARY KEY REFERENCES public.clinics(id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK (mode IN ('test', 'live')),
  public_key TEXT NOT NULL CHECK (public_key ~ '^pk_(test|live)_[A-Za-z0-9]{8,100}$'),
  secret_key_enc TEXT NOT NULL CHECK (secret_key_enc LIKE 'v1.%' AND char_length(secret_key_enc) <= 1000),
  secret_key_last4 TEXT NOT NULL CHECK (secret_key_last4 ~ '^[A-Za-z0-9]{4}$'),
  webhook_id TEXT NOT NULL CHECK (char_length(webhook_id) BETWEEN 4 AND 100),
  webhook_secret_enc TEXT NOT NULL CHECK (webhook_secret_enc LIKE 'v1.%' AND char_length(webhook_secret_enc) <= 1000),
  -- What the patient may pay with, as turned on in the clinic's own PayMongo account.
  methods TEXT[] NOT NULL DEFAULT ARRAY['card']::TEXT[]
    CHECK (cardinality(methods) BETWEEN 1 AND 4 AND methods <@ ARRAY['card', 'gcash', 'paymaya', 'qrph']::TEXT[]),
  connected_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_paid_at TIMESTAMPTZ,
  CHECK (public_key LIKE 'pk_' || mode || '_%')
);
ALTER TABLE public.clinic_payment_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.clinic_payment_accounts FROM PUBLIC, anon, authenticated;
-- No policies: only the service role (server code) reads or writes it.

-- -----------------------------------------------------------------------------
-- Pay online links for visit bills
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bill_payment_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  bill_id UUID NOT NULL REFERENCES public.visit_bills(id) ON DELETE CASCADE,
  amount_php NUMERIC(10,2) NOT NULL CHECK (amount_php >= 20 AND amount_php <= 1000000),
  mode TEXT NOT NULL CHECK (mode IN ('test', 'live')),
  checkout_session_id TEXT NOT NULL UNIQUE CHECK (char_length(checkout_session_id) BETWEEN 4 AND 100),
  checkout_url TEXT NOT NULL CHECK (checkout_url LIKE 'https://%' AND char_length(checkout_url) <= 500),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'cancelled')),
  paymongo_payment_id TEXT CHECK (char_length(paymongo_payment_id) <= 100),
  paid_php NUMERIC(10,2) CHECK (paid_php > 0),
  paid_at TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((status = 'paid') = (paid_at IS NOT NULL AND paid_php IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_bill_payment_links_bill ON public.bill_payment_links(bill_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bill_payment_links_clinic ON public.bill_payment_links(clinic_id, created_at DESC);

ALTER TABLE public.bill_payment_links ENABLE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE ON public.bill_payment_links FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS "Members read clinic pay links" ON public.bill_payment_links;
CREATE POLICY "Members read clinic pay links" ON public.bill_payment_links
  FOR SELECT TO authenticated
  USING (public.is_clinic_member(clinic_id) AND public.clinic_has_billing(clinic_id));

ALTER TABLE public.visit_bills DROP CONSTRAINT IF EXISTS visit_bills_payment_method_check;
ALTER TABLE public.visit_bills ADD CONSTRAINT visit_bills_payment_method_check
  CHECK (payment_method IN ('cash', 'ewallet', 'card', 'hmo', 'mixed', 'unpaid', 'online'));

-- -----------------------------------------------------------------------------
-- A paid link, confirmed by PayMongo: applied to its bill exactly once.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_online_bill_payment(
  p_checkout_session_id TEXT,
  p_payment_id TEXT,
  p_paid_php NUMERIC
) RETURNS public.bill_payment_links
LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
DECLARE
  v_link public.bill_payment_links;
  v_bill public.visit_bills;
  v_paid NUMERIC := round(p_paid_php, 2);
BEGIN
  SELECT * INTO v_link FROM public.bill_payment_links WHERE checkout_session_id = p_checkout_session_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = '22023'; END IF;
  IF v_link.status = 'paid' THEN RETURN v_link; END IF;
  IF v_paid IS NULL OR v_paid <= 0 OR v_paid > 1000000 THEN RAISE EXCEPTION 'invalid_amount' USING ERRCODE = '22023'; END IF;
  IF p_payment_id IS NULL OR p_payment_id !~ '^[A-Za-z0-9_]{4,100}$' THEN RAISE EXCEPTION 'invalid_payment' USING ERRCODE = '22023'; END IF;

  UPDATE public.bill_payment_links
     SET status = 'paid', paid_php = v_paid, paid_at = NOW(), paymongo_payment_id = p_payment_id
   WHERE id = v_link.id
  RETURNING * INTO v_link;

  -- The patient paid even if staff voided the bill meanwhile: keep the money on the
  -- link (visible on the bill page) and leave the voided bill alone.
  SELECT * INTO v_bill FROM public.visit_bills WHERE id = v_link.bill_id FOR UPDATE;
  IF v_bill.voided_at IS NULL THEN
    UPDATE public.visit_bills
       SET paid_php = paid_php + v_paid,
           payment_method = CASE WHEN payment_method = 'unpaid' THEN 'online' ELSE payment_method END
     WHERE id = v_bill.id
    RETURNING * INTO v_bill;
    IF v_bill.paid_php >= v_bill.patient_due_php THEN
      UPDATE public.appointments SET is_paid = TRUE WHERE id = v_bill.appointment_id AND NOT is_paid;
    END IF;
  END IF;

  UPDATE public.clinic_payment_accounts SET last_paid_at = NOW() WHERE clinic_id = v_link.clinic_id;

  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (v_link.clinic_id, NULL, 'billing.paid_online', 'visit_bills', v_link.bill_id,
          jsonb_build_object('amount_php', v_paid, 'link_id', v_link.id, 'mode', v_link.mode,
                             'bill_voided', v_bill.voided_at IS NOT NULL));
  RETURN v_link;
END;
$$;
REVOKE ALL ON FUNCTION public.record_online_bill_payment(TEXT, TEXT, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_online_bill_payment(TEXT, TEXT, NUMERIC) TO service_role;

-- -----------------------------------------------------------------------------
-- apply_clinic_upgrade() / remove_clinic_addon() from 032, plus Online payments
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
                         'addon_reports', 'addon_billing', 'addon_online_payments');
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
    WHEN 'addon_online_payments' THEN
      v_details := jsonb_build_object('already_active', v_clinic.has_online_payments);
      UPDATE public.clinics SET has_online_payments = TRUE WHERE id = p_clinic_id;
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
                'addon_reports', 'addon_billing', 'addon_online_payments') THEN v_qty := 1; END IF;
  IF v_qty < 1 OR v_qty > v_addon.quantity THEN RAISE EXCEPTION 'invalid_quantity' USING ERRCODE = '22023'; END IF;

  CASE p_code
    WHEN 'addon_dispensary' THEN UPDATE public.clinics SET has_dispensary = FALSE WHERE id = p_clinic_id;
    WHEN 'addon_custom_templates' THEN UPDATE public.clinics SET has_custom_templates = FALSE WHERE id = p_clinic_id;
    WHEN 'addon_audit_logs' THEN UPDATE public.clinics SET has_audit_logs = FALSE WHERE id = p_clinic_id;
    WHEN 'addon_staff_chat' THEN UPDATE public.clinics SET has_staff_chat = FALSE WHERE id = p_clinic_id;
    WHEN 'addon_reports' THEN UPDATE public.clinics SET reports_addon_enabled = FALSE WHERE id = p_clinic_id;
    WHEN 'addon_billing' THEN UPDATE public.clinics SET billing_addon_enabled = FALSE WHERE id = p_clinic_id;
    -- Turning it off stops new pay links; the clinic's PayMongo stays connected until the owner disconnects.
    WHEN 'addon_online_payments' THEN UPDATE public.clinics SET has_online_payments = FALSE WHERE id = p_clinic_id;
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
