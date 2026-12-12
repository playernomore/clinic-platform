-- =============================================================================
-- 032: Clinic owners buy add-ons themselves, several at once, with one payment.
--
--   * Reports and Billing join the add-on catalog (addon_reports, addon_billing,
--     PHP 990/mo each). apply_clinic_upgrade() / remove_clinic_addon() switch
--     clinics.reports_addon_enabled / billing_addon_enabled, as the old control
--     panel's switches do.
--   * addon_orders: one row per cart the owner pays for. The cart's lines are a
--     sales_invoice (014) with one line per add-on, so paying it runs the same
--     pay_sales_invoice() as the control panel: every line is applied once.
--     The owner's proof image sits in the private subscription-proofs bucket
--     (030) at {clinic_id}/{uuid}.ext, and a copy goes to VELTY Admin
--     (core_request_id). When the payment is approved there, Care pays the
--     invoice, which turns the add-ons on (lib/subscription/core-sync.ts).
--   * One order waits for review per clinic at a time.
--   Owners read their clinic's orders. Writes are service role only.
--   Idempotent: safe to run twice.
-- =============================================================================

INSERT INTO public.upgrade_catalog (code, name, billing_type, price_php, sort_order) VALUES
  ('addon_reports', 'Reports', 'recurring', 990, 80),
  ('addon_billing', 'Billing', 'recurring', 990, 90)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name, billing_type = EXCLUDED.billing_type,
  price_php = EXCLUDED.price_php, sort_order = EXCLUDED.sort_order;

CREATE TABLE IF NOT EXISTS public.addon_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  invoice_id UUID NOT NULL UNIQUE REFERENCES public.sales_invoices(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'rejected', 'cancelled')),
  amount_php NUMERIC(10,2) NOT NULL CHECK (amount_php > 0 AND amount_php <= 1000000),
  method TEXT NOT NULL CHECK (method IN ('gcash', 'paymaya', 'bank_transfer', 'other')),
  reference TEXT NOT NULL CHECK (char_length(reference) BETWEEN 4 AND 80),
  paid_on DATE NOT NULL,
  note TEXT CHECK (char_length(note) <= 300),
  proof_path TEXT NOT NULL CHECK (char_length(proof_path) <= 200),
  submitted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  core_request_id UUID UNIQUE,
  reviewed_by TEXT CHECK (char_length(reviewed_by) <= 254),
  reviewed_at TIMESTAMPTZ,
  rejection_reason TEXT CHECK (char_length(rejection_reason) <= 200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (status <> 'rejected' OR rejection_reason IS NOT NULL),
  CHECK ((status IN ('paid', 'rejected')) = (reviewed_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_addon_orders_pending
  ON public.addon_orders(clinic_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_addon_orders_clinic ON public.addon_orders(clinic_id, created_at DESC);

ALTER TABLE public.addon_orders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Owners read add-on orders" ON public.addon_orders;
CREATE POLICY "Owners read add-on orders" ON public.addon_orders
  FOR SELECT TO authenticated USING (public.is_clinic_owner(clinic_id));
-- No INSERT/UPDATE/DELETE policies: the server (service role) writes.
REVOKE INSERT, UPDATE, DELETE ON public.addon_orders FROM anon, authenticated;

-- -----------------------------------------------------------------------------
-- apply_clinic_upgrade() / remove_clinic_addon(): 027 plus Reports and Billing.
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
                         'addon_reports', 'addon_billing');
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
                'addon_reports', 'addon_billing') THEN v_qty := 1; END IF;
  IF v_qty < 1 OR v_qty > v_addon.quantity THEN RAISE EXCEPTION 'invalid_quantity' USING ERRCODE = '22023'; END IF;

  CASE p_code
    WHEN 'addon_dispensary' THEN UPDATE public.clinics SET has_dispensary = FALSE WHERE id = p_clinic_id;
    WHEN 'addon_custom_templates' THEN UPDATE public.clinics SET has_custom_templates = FALSE WHERE id = p_clinic_id;
    WHEN 'addon_audit_logs' THEN UPDATE public.clinics SET has_audit_logs = FALSE WHERE id = p_clinic_id;
    WHEN 'addon_staff_chat' THEN UPDATE public.clinics SET has_staff_chat = FALSE WHERE id = p_clinic_id;
    WHEN 'addon_reports' THEN UPDATE public.clinics SET reports_addon_enabled = FALSE WHERE id = p_clinic_id;
    WHEN 'addon_billing' THEN UPDATE public.clinics SET billing_addon_enabled = FALSE WHERE id = p_clinic_id;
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
