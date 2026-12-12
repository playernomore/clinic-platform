-- =============================================================================
-- 030: Clinic owners upload proof of a GCash / bank payment for their
-- VELTY Care subscription; VELTY staff approve or reject it in VELTY Admin
-- (controlpanel.veltysolutions.com).
--
--   * subscription_payments.provider 'proof': a row the owner submitted.
--     status 'pending' = waiting for review; approve runs the existing
--     apply_subscription_payment() (receipt number, paid_until, clinic
--     active); reject sets 'failed' with failure_reason.
--   * One proof waiting for review per clinic at a time.
--   * Proof images live in the private bucket subscription-proofs at
--     {clinic_id}/{uuid}.{png|jpg}: no names in the path. No storage
--     policies: only the server (service role) reads or writes them, and
--     VELTY Admin opens them through short-lived signed links.
--   * Not counted in the clinic's storage quota (track_record_storage only
--     counts patient-records, clinic-public and staff-files).
--   Writes stay service-role only, as in 024.
--   Idempotent: safe to run twice.
-- =============================================================================

ALTER TABLE public.subscription_payments DROP CONSTRAINT IF EXISTS subscription_payments_provider_check;
ALTER TABLE public.subscription_payments
  ADD CONSTRAINT subscription_payments_provider_check CHECK (provider IN ('paymongo', 'manual', 'proof'));

ALTER TABLE public.subscription_payments
  ADD COLUMN IF NOT EXISTS proof_path TEXT CHECK (char_length(proof_path) <= 200),
  ADD COLUMN IF NOT EXISTS submitted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_by TEXT CHECK (char_length(reviewed_by) <= 254),
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

ALTER TABLE public.subscription_payments DROP CONSTRAINT IF EXISTS subscription_payments_proof_check;
ALTER TABLE public.subscription_payments
  ADD CONSTRAINT subscription_payments_proof_check CHECK (provider <> 'proof' OR proof_path IS NOT NULL);

CREATE UNIQUE INDEX IF NOT EXISTS uq_subscription_payments_pending_proof
  ON public.subscription_payments(clinic_id) WHERE provider = 'proof' AND status = 'pending';
CREATE INDEX IF NOT EXISTS idx_subscription_payments_review
  ON public.subscription_payments(created_at) WHERE provider = 'proof' AND status = 'pending';

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('subscription-proofs', 'subscription-proofs', FALSE, 5242880, ARRAY['image/png', 'image/jpeg'])
ON CONFLICT (id) DO UPDATE SET public = FALSE, file_size_limit = 5242880, allowed_mime_types = ARRAY['image/png', 'image/jpeg'];
