-- 031: payment proofs are also sent to VELTY Admin (api.veltysolutions.com, POST /v1/billing-proofs).
-- core_request_id is the id VELTY Admin gave the copy. When the founder approves or refuses it there,
-- Care finds its own proof by this id and applies the same decision (lib/subscription/core-sync.ts).
-- Idempotent. No new rights: only the server (service role) reads or writes this column.

ALTER TABLE public.subscription_payments
  ADD COLUMN IF NOT EXISTS core_request_id UUID;

CREATE UNIQUE INDEX IF NOT EXISTS uq_subscription_payments_core_request
  ON public.subscription_payments(core_request_id) WHERE core_request_id IS NOT NULL;
