-- 026: support tickets from the Business Management App (VELTY ERP, repo velty-ims).
-- Its customers send tickets to /api/erp/support with their own sign-in; the tickets
-- live here with the clinic and studio ones, under product 'erp' (tenant_id = the
-- business's id in the ERP database).

DO $$
DECLARE c record;
BEGIN
  -- 025 made the product check inline, so drop it by what it checks, whatever its name.
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.support_tickets'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%product%care%studio%'
  LOOP
    EXECUTE format('ALTER TABLE public.support_tickets DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.support_tickets
  ADD CONSTRAINT support_tickets_product_check CHECK (product IN ('care', 'studio', 'erp'));
