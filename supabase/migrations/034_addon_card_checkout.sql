-- =============================================================================
-- 034: Pay for a cart of add-ons by credit or debit card (PayMongo Checkout).
--
--   * addon_orders gets method 'online' (PayMongo: card first, then GCash, Maya,
--     QR Ph, online banking), checkout_session_id and checkout_url. An online
--     order has no proof image, so proof_path may be empty for it only.
--   * The PayMongo webhook (/api/payments/paymongo) finds the order by its
--     session, reads the session back from PayMongo, then pays the invoice
--     (pay_sales_invoice turns every add-on on) and marks the order paid.
--   * An unfinished card checkout never blocks a GCash/bank proof: the
--     one-waiting-order rule now counts proof orders only. Starting a new card
--     checkout cancels the clinic's older unfinished ones.
--   Idempotent: safe to run twice.
-- =============================================================================

ALTER TABLE public.addon_orders ADD COLUMN IF NOT EXISTS checkout_session_id TEXT;
ALTER TABLE public.addon_orders ADD COLUMN IF NOT EXISTS checkout_url TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_addon_orders_checkout_session
  ON public.addon_orders(checkout_session_id) WHERE checkout_session_id IS NOT NULL;
ALTER TABLE public.addon_orders ALTER COLUMN proof_path DROP NOT NULL;

ALTER TABLE public.addon_orders DROP CONSTRAINT IF EXISTS addon_orders_method_check;
ALTER TABLE public.addon_orders ADD CONSTRAINT addon_orders_method_check
  CHECK (method IN ('gcash', 'paymaya', 'bank_transfer', 'other', 'online'));
ALTER TABLE public.addon_orders DROP CONSTRAINT IF EXISTS addon_orders_proof_or_online;
ALTER TABLE public.addon_orders ADD CONSTRAINT addon_orders_proof_or_online
  CHECK (method = 'online' OR proof_path IS NOT NULL);
ALTER TABLE public.addon_orders DROP CONSTRAINT IF EXISTS addon_orders_checkout_lengths;
ALTER TABLE public.addon_orders ADD CONSTRAINT addon_orders_checkout_lengths
  CHECK (char_length(checkout_session_id) <= 100 AND char_length(checkout_url) <= 500);

DROP INDEX IF EXISTS public.uq_addon_orders_pending;
CREATE UNIQUE INDEX uq_addon_orders_pending
  ON public.addon_orders(clinic_id) WHERE status = 'pending' AND method <> 'online';
