-- =============================================================================
-- 024: Subscription payments (PayMongo) and billing emails.
--
--   * clinics.paid_until: the end of the period the clinic has paid for.
--     NULL = no online/recorded payment yet (trials, and clinics VELTY
--     converted by hand before 024: those never lapse on their own).
--     clinics.billing_cycle: 'monthly' or 'annual', the last cycle paid.
--   * subscription_payments: one row per checkout or manual payment. A
--     checkout row starts 'pending'; PayMongo's webhook (or VELTY staff for
--     GCash/bank/cash) makes it 'paid' through apply_subscription_payment(),
--     which moves paid_until and turns the clinic active. Idempotent: a paid
--     row is never applied twice.
--   * Receipt numbers: VC-<year>-<000001>, given when the payment is applied.
--     These are acknowledgement receipts, not BIR official receipts.
--   * Lapse rule (same as the trial, Jefferson 2026-12-10): when paid_until
--     passes, 7 days' grace, then the daily billing cron suspends the clinic
--     (website and online booking off; staff keep reading and exporting).
--   * billing_email_log: one row per lifecycle email so the daily cron never
--     sends the same email twice for the same period.
--   Writes are service role only (webhook, cron, Control Panel). Owners read
--   their clinic's payments.
--   Idempotent: safe to run twice.
-- =============================================================================

ALTER TABLE public.clinics
  ADD COLUMN IF NOT EXISTS paid_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS billing_cycle TEXT;

ALTER TABLE public.clinics DROP CONSTRAINT IF EXISTS clinics_billing_cycle_check;
ALTER TABLE public.clinics
  ADD CONSTRAINT clinics_billing_cycle_check CHECK (billing_cycle IS NULL OR billing_cycle IN ('monthly', 'annual'));

CREATE INDEX IF NOT EXISTS idx_clinics_paid_until ON public.clinics(paid_until) WHERE paid_until IS NOT NULL;

CREATE SEQUENCE IF NOT EXISTS public.subscription_receipt_seq;

CREATE TABLE IF NOT EXISTS public.subscription_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('paymongo', 'manual')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'cancelled')),
  plan_tier TEXT NOT NULL CHECK (plan_tier IN ('A', 'B', 'C')),
  cycle TEXT NOT NULL CHECK (cycle IN ('monthly', 'annual')),
  amount_php NUMERIC(10,2) NOT NULL CHECK (amount_php > 0 AND amount_php <= 1000000),
  -- What the amount covers, for the receipt: [{ "label": "...", "amount_php": 0 }]
  line_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  checkout_session_id TEXT UNIQUE,
  checkout_url TEXT,
  provider_payment_id TEXT UNIQUE,
  method TEXT CHECK (char_length(method) <= 40),
  reference TEXT CHECK (char_length(reference) <= 80),
  note TEXT CHECK (char_length(note) <= 300),
  failure_reason TEXT CHECK (char_length(failure_reason) <= 200),
  receipt_number TEXT UNIQUE,
  period_start TIMESTAMPTZ,
  period_end TIMESTAMPTZ,
  paid_at TIMESTAMPTZ,
  bill_to_email TEXT CHECK (char_length(bill_to_email) <= 254),
  receipt_emailed_at TIMESTAMPTZ,
  recorded_by TEXT CHECK (char_length(recorded_by) <= 254),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (status <> 'paid' OR (paid_at IS NOT NULL AND receipt_number IS NOT NULL AND period_end IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_subscription_payments_clinic
  ON public.subscription_payments(clinic_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_subscription_payments_paid
  ON public.subscription_payments(paid_at DESC) WHERE status = 'paid';

ALTER TABLE public.subscription_payments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Owners read subscription payments" ON public.subscription_payments;
CREATE POLICY "Owners read subscription payments" ON public.subscription_payments
  FOR SELECT TO authenticated
  USING (public.is_clinic_owner(clinic_id));
-- No INSERT/UPDATE/DELETE policies: the service role writes.

CREATE TABLE IF NOT EXISTS public.billing_email_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN (
    'welcome', 'trial_ending', 'trial_ended', 'renewal_due', 'payment_overdue',
    'payment_failed', 'suspended', 'receipt'
  )),
  -- Which period it was about (a date, or a payment id), so each email goes once.
  period_key TEXT NOT NULL CHECK (char_length(period_key) <= 80),
  status TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'skipped')),
  error_code TEXT CHECK (char_length(error_code) <= 60),
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (clinic_id, kind, period_key)
);
ALTER TABLE public.billing_email_log ENABLE ROW LEVEL SECURITY;
-- Service role only (no policies).

-- -----------------------------------------------------------------------------
-- Apply a payment: the one place a clinic's paid period moves.
--   start = the later of now, the current paid_until and (during a running
--   trial) the trial end, so paying early never loses days.
--   end   = start + 1 month or 1 year.
-- Returns the row; a row that is already paid comes back unchanged.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_subscription_payment(
  p_payment_id UUID,
  p_paid_at TIMESTAMPTZ DEFAULT NOW(),
  p_provider_payment_id TEXT DEFAULT NULL,
  p_method TEXT DEFAULT NULL
) RETURNS public.subscription_payments
LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
DECLARE
  v_pay public.subscription_payments;
  v_clinic public.clinics;
  v_start TIMESTAMPTZ;
  v_end TIMESTAMPTZ;
  v_receipt TEXT;
BEGIN
  SELECT * INTO v_pay FROM public.subscription_payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = '22023'; END IF;
  IF v_pay.status = 'paid' THEN RETURN v_pay; END IF;

  SELECT * INTO v_clinic FROM public.clinics WHERE id = v_pay.clinic_id FOR UPDATE;
  v_start := greatest(
    coalesce(p_paid_at, now()),
    coalesce(v_clinic.paid_until, '-infinity'::timestamptz),
    CASE WHEN v_clinic.status = 'trial' THEN coalesce(v_clinic.trial_ends_at, '-infinity'::timestamptz)
         ELSE '-infinity'::timestamptz END
  );
  v_end := v_start + CASE WHEN v_pay.cycle = 'annual' THEN interval '1 year' ELSE interval '1 month' END;
  v_receipt := 'VC-' || to_char(coalesce(p_paid_at, now()) AT TIME ZONE 'Asia/Manila', 'YYYY') || '-'
               || lpad(nextval('public.subscription_receipt_seq')::text, 6, '0');

  UPDATE public.subscription_payments SET
    status = 'paid',
    paid_at = coalesce(p_paid_at, now()),
    provider_payment_id = coalesce(p_provider_payment_id, provider_payment_id),
    method = coalesce(p_method, method),
    period_start = v_start,
    period_end = v_end,
    receipt_number = v_receipt,
    failure_reason = NULL
  WHERE id = v_pay.id
  RETURNING * INTO v_pay;

  UPDATE public.clinics SET
    status = 'active',
    trial_ends_at = NULL,
    paid_until = v_end,
    billing_cycle = v_pay.cycle
  WHERE id = v_clinic.id;

  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (v_clinic.id, NULL, 'subscription.paid', 'subscription_payments', v_pay.id,
          jsonb_build_object('receipt', v_receipt, 'amount_php', v_pay.amount_php, 'cycle', v_pay.cycle,
                             'provider', v_pay.provider, 'paid_until', v_end, 'was_status', v_clinic.status));
  RETURN v_pay;
END;
$$;
REVOKE ALL ON FUNCTION public.apply_subscription_payment(UUID, TIMESTAMPTZ, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_subscription_payment(UUID, TIMESTAMPTZ, TEXT, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- Suspend clinics whose paid period ended more than 7 days ago. Returns the
-- suspended clinic ids (the cron emails their owners).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.suspend_lapsed_subscriptions(p_now TIMESTAMPTZ DEFAULT NOW())
RETURNS SETOF UUID
LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
BEGIN
  RETURN QUERY
  WITH hit AS (
    UPDATE public.clinics SET status = 'suspended'
    WHERE status = 'active' AND paid_until IS NOT NULL AND paid_until + interval '7 days' <= p_now
    RETURNING id
  ), logged AS (
    INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
    SELECT id, NULL, 'subscription.lapsed_suspended', 'clinics', id, '{}'::jsonb FROM hit
    RETURNING clinic_id
  )
  SELECT clinic_id FROM logged;
END;
$$;
REVOKE ALL ON FUNCTION public.suspend_lapsed_subscriptions(TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.suspend_lapsed_subscriptions(TIMESTAMPTZ) TO service_role;
