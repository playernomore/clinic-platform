-- =============================================================================
-- 018: In-Clinic Dispensary add-on (tables are in 014).
--
--   * dispensary_receive_stock(): a new batch (lot, expiry, boxes, tablets per
--     box, price per tablet). Expired stock cannot be received.
--   * dispensary_open_box(): one sealed box becomes loose tablets.
--   * dispensary_adjust_stock(): counted stock or write-off, with a reason.
--   * dispense_sale(): one checkout. Per medicine, takes tablets FEFO (first
--     expiry, first out) from unexpired batches, loose tablets first, opening
--     boxes as needed. Senior Citizen / PWD (RA 9994 / RA 10754): on eligible
--     medicines, VAT-exempt (when the clinic is VAT-registered) then 20% off,
--     the same math as compute_visit_bill() (009). All or nothing.
--   * Every write needs the add-on and clinic membership, and is audited.
-- Idempotent: safe to run twice.
-- =============================================================================

ALTER TABLE public.dispensary_sales
  ADD COLUMN IF NOT EXISTS discount_id TEXT CHECK (discount_id IS NULL OR char_length(discount_id) <= 40),
  ADD COLUMN IF NOT EXISTS sale_number INT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_dispensary_sales_number ON public.dispensary_sales(clinic_id, sale_number);

CREATE OR REPLACE FUNCTION public.dispensary_guard(p_clinic_id UUID)
RETURNS VOID LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_clinic_member(p_clinic_id) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF NOT public.clinic_has_dispensary(p_clinic_id) THEN RAISE EXCEPTION 'addon_required' USING ERRCODE = '42501'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.dispensary_guard(UUID) FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Stock
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dispensary_receive_stock(
  p_clinic_id UUID, p_medicine TEXT, p_generic TEXT, p_lot TEXT, p_expiry DATE,
  p_boxes INT, p_tablets_per_box INT, p_price_per_tablet NUMERIC, p_vat_exempt_eligible BOOLEAN DEFAULT TRUE
) RETURNS public.dispensary_batches
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_name TEXT := btrim(regexp_replace(coalesce(p_medicine, ''), '\s+', ' ', 'g'));
  v_row public.dispensary_batches;
BEGIN
  PERFORM public.dispensary_guard(p_clinic_id);
  IF char_length(v_name) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'invalid_name' USING ERRCODE = '22023'; END IF;
  IF p_expiry IS NULL OR p_expiry <= (NOW() AT TIME ZONE 'Asia/Manila')::date THEN
    RAISE EXCEPTION 'invalid_expiry' USING ERRCODE = '22023';
  END IF;
  IF coalesce(p_boxes, -1) NOT BETWEEN 1 AND 10000 OR coalesce(p_tablets_per_box, 0) NOT BETWEEN 1 AND 10000 THEN
    RAISE EXCEPTION 'invalid_quantity' USING ERRCODE = '22023';
  END IF;
  IF p_price_per_tablet IS NULL OR p_price_per_tablet < 0 OR p_price_per_tablet > 100000 THEN
    RAISE EXCEPTION 'invalid_price' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.dispensary_batches (
    clinic_id, medicine_name, generic_name, lot_number, expiry_date, boxes_in_stock, tablets_per_box,
    loose_tablets, price_per_tablet, is_vat_exempt_eligible
  ) VALUES (
    p_clinic_id, v_name, nullif(btrim(coalesce(p_generic, '')), ''), nullif(btrim(coalesce(p_lot, '')), ''),
    p_expiry, p_boxes, p_tablets_per_box, 0, round(p_price_per_tablet, 2), coalesce(p_vat_exempt_eligible, TRUE)
  ) RETURNING * INTO v_row;
  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (p_clinic_id, auth.uid(), 'dispensary.stock_received', 'dispensary_batches', v_row.id,
          jsonb_build_object('medicine', v_name, 'boxes', p_boxes, 'expiry', p_expiry));
  RETURN v_row;
END $$;
REVOKE ALL ON FUNCTION public.dispensary_receive_stock(UUID, TEXT, TEXT, TEXT, DATE, INT, INT, NUMERIC, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dispensary_receive_stock(UUID, TEXT, TEXT, TEXT, DATE, INT, INT, NUMERIC, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.dispensary_open_box(p_batch_id UUID)
RETURNS public.dispensary_batches
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_row public.dispensary_batches;
BEGIN
  SELECT * INTO v_row FROM public.dispensary_batches WHERE id = p_batch_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  PERFORM public.dispensary_guard(v_row.clinic_id);
  IF v_row.boxes_in_stock < 1 THEN RAISE EXCEPTION 'no_boxes' USING ERRCODE = '22023'; END IF;
  UPDATE public.dispensary_batches
  SET boxes_in_stock = boxes_in_stock - 1, loose_tablets = loose_tablets + tablets_per_box
  WHERE id = p_batch_id RETURNING * INTO v_row;
  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (v_row.clinic_id, auth.uid(), 'dispensary.box_opened', 'dispensary_batches', v_row.id,
          jsonb_build_object('medicine', v_row.medicine_name));
  RETURN v_row;
END $$;
REVOKE ALL ON FUNCTION public.dispensary_open_box(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dispensary_open_box(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.dispensary_adjust_stock(p_batch_id UUID, p_boxes INT, p_loose INT, p_reason TEXT)
RETURNS public.dispensary_batches
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_old public.dispensary_batches;
  v_row public.dispensary_batches;
  v_reason TEXT := nullif(left(btrim(coalesce(p_reason, '')), 200), '');
BEGIN
  SELECT * INTO v_old FROM public.dispensary_batches WHERE id = p_batch_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  PERFORM public.dispensary_guard(v_old.clinic_id);
  IF coalesce(p_boxes, -1) NOT BETWEEN 0 AND 10000 OR coalesce(p_loose, -1) NOT BETWEEN 0 AND 1000000 THEN
    RAISE EXCEPTION 'invalid_quantity' USING ERRCODE = '22023';
  END IF;
  IF v_reason IS NULL THEN RAISE EXCEPTION 'reason_required' USING ERRCODE = '22023'; END IF;
  UPDATE public.dispensary_batches SET boxes_in_stock = p_boxes, loose_tablets = p_loose
  WHERE id = p_batch_id RETURNING * INTO v_row;
  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (v_row.clinic_id, auth.uid(), 'dispensary.stock_adjusted', 'dispensary_batches', v_row.id,
          jsonb_build_object('medicine', v_row.medicine_name, 'reason', v_reason,
                             'from', jsonb_build_object('boxes', v_old.boxes_in_stock, 'loose', v_old.loose_tablets),
                             'to', jsonb_build_object('boxes', p_boxes, 'loose', p_loose)));
  RETURN v_row;
END $$;
REVOKE ALL ON FUNCTION public.dispensary_adjust_stock(UUID, INT, INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dispensary_adjust_stock(UUID, INT, INT, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- Checkout
-- p_items: [{"medicine_name": "Amoxicillin 500mg", "quantity": 21}, ...]
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dispense_sale(
  p_clinic_id UUID,
  p_items JSONB,
  p_discount_type TEXT DEFAULT 'none',
  p_discount_id TEXT DEFAULT NULL,
  p_patient_id UUID DEFAULT NULL,
  p_appointment_id UUID DEFAULT NULL
) RETURNS public.dispensary_sales
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_today DATE := (NOW() AT TIME ZONE 'Asia/Manila')::date;
  v_item JSONB;
  v_name TEXT;
  v_qty INT;
  v_need INT;
  v_take INT;
  v_batch public.dispensary_batches;
  v_lines JSONB := '[]'::jsonb;
  v_allocs JSONB;
  v_line_total NUMERIC;
  v_eligible_total NUMERIC := 0;
  v_other_total NUMERIC := 0;
  v_vat BOOLEAN;
  v_calc RECORD;
  v_discount_id TEXT := nullif(btrim(coalesce(p_discount_id, '')), '');
  v_sale public.dispensary_sales;
  v_seen TEXT[] := '{}';
BEGIN
  PERFORM public.dispensary_guard(p_clinic_id);
  IF p_discount_type NOT IN ('none', 'senior_citizen', 'pwd') THEN RAISE EXCEPTION 'invalid_discount' USING ERRCODE = '22023'; END IF;
  IF p_discount_type <> 'none' AND v_discount_id IS NULL THEN RAISE EXCEPTION 'discount_id_required' USING ERRCODE = '22023'; END IF;
  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 30 THEN
    RAISE EXCEPTION 'invalid_items' USING ERRCODE = '22023';
  END IF;
  IF p_patient_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.patients WHERE id = p_patient_id AND clinic_id = p_clinic_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_appointment_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.appointments WHERE id = p_appointment_id AND clinic_id = p_clinic_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  -- Validate every line before touching stock.
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_name := btrim(coalesce(v_item->>'medicine_name', ''));
    v_qty := CASE WHEN coalesce(v_item->>'quantity', '') ~ '^\d{1,6}$' THEN (v_item->>'quantity')::int ELSE 0 END;
    IF v_name = '' OR char_length(v_name) > 120 OR v_qty < 1 OR v_qty > 100000 THEN
      RAISE EXCEPTION 'invalid_items' USING ERRCODE = '22023';
    END IF;
    IF lower(v_name) = ANY (v_seen) THEN RAISE EXCEPTION 'duplicate_item' USING ERRCODE = '22023'; END IF;
    v_seen := v_seen || lower(v_name);
  END LOOP;

  PERFORM pg_advisory_xact_lock(hashtext('dispensary:' || p_clinic_id::text));
  SELECT billing_vat_registered INTO v_vat FROM public.clinics WHERE id = p_clinic_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_name := btrim(coalesce(v_item->>'medicine_name', ''));
    v_qty := CASE WHEN coalesce(v_item->>'quantity', '') ~ '^\d{1,6}$' THEN (v_item->>'quantity')::int ELSE 0 END;

    v_need := v_qty;
    v_allocs := '[]'::jsonb;
    v_line_total := 0;
    FOR v_batch IN
      SELECT * FROM public.dispensary_batches
      WHERE clinic_id = p_clinic_id AND lower(medicine_name) = lower(v_name)
        AND expiry_date > v_today AND (loose_tablets > 0 OR boxes_in_stock > 0)
      ORDER BY expiry_date, created_at
      FOR UPDATE
    LOOP
      EXIT WHEN v_need = 0;
      -- Open boxes until the loose tablets cover what is still needed (or none left).
      WHILE v_batch.loose_tablets < v_need AND v_batch.boxes_in_stock > 0 LOOP
        v_batch.boxes_in_stock := v_batch.boxes_in_stock - 1;
        v_batch.loose_tablets := v_batch.loose_tablets + v_batch.tablets_per_box;
      END LOOP;
      v_take := least(v_need, v_batch.loose_tablets);
      CONTINUE WHEN v_take = 0;
      UPDATE public.dispensary_batches
      SET boxes_in_stock = v_batch.boxes_in_stock, loose_tablets = v_batch.loose_tablets - v_take
      WHERE id = v_batch.id;
      v_need := v_need - v_take;
      v_line_total := v_line_total + round(v_take * v_batch.price_per_tablet, 2);
      v_allocs := v_allocs || jsonb_build_object(
        'batch_id', v_batch.id, 'lot_number', v_batch.lot_number, 'expiry_date', v_batch.expiry_date,
        'quantity', v_take, 'price_per_tablet', v_batch.price_per_tablet, 'vat_exempt_eligible', v_batch.is_vat_exempt_eligible);
      IF v_batch.is_vat_exempt_eligible THEN
        v_eligible_total := v_eligible_total + round(v_take * v_batch.price_per_tablet, 2);
      ELSE
        v_other_total := v_other_total + round(v_take * v_batch.price_per_tablet, 2);
      END IF;
    END LOOP;
    IF v_need > 0 THEN
      RAISE EXCEPTION 'insufficient_stock: %', v_name USING ERRCODE = '22023';
    END IF;
    v_lines := v_lines || jsonb_build_object('medicine_name', v_name, 'quantity', v_qty, 'amount', v_line_total, 'batches', v_allocs);
  END LOOP;

  SELECT * INTO v_calc FROM public.compute_visit_bill(v_eligible_total, 0, p_discount_type <> 'none', coalesce(v_vat, FALSE));

  INSERT INTO public.dispensary_sales (
    clinic_id, patient_id, consultation_id, items, subtotal, discount_type, discount_id,
    vat_exempt_amount, discount_amount, total_payable, created_by, sale_number
  ) VALUES (
    p_clinic_id, p_patient_id, p_appointment_id, v_lines, v_eligible_total + v_other_total, p_discount_type, v_discount_id,
    v_calc.vat_exempt, v_calc.discount, v_calc.due + v_other_total, auth.uid(),
    (SELECT coalesce(max(sale_number), 0) + 1 FROM public.dispensary_sales WHERE clinic_id = p_clinic_id)
  ) RETURNING * INTO v_sale;

  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (p_clinic_id, auth.uid(), 'dispensary.sale_recorded', 'dispensary_sales', v_sale.id,
          jsonb_build_object('items', jsonb_array_length(v_lines), 'total', v_sale.total_payable,
                             'discount_type', p_discount_type, 'patient_id', p_patient_id));
  RETURN v_sale;
END $$;
REVOKE ALL ON FUNCTION public.dispense_sale(UUID, JSONB, TEXT, TEXT, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dispense_sale(UUID, JSONB, TEXT, TEXT, UUID, UUID) TO authenticated;

-- Stock changes only through the functions above, so every change is checked and audited.
DROP POLICY IF EXISTS "Members manage dispensary stock" ON public.dispensary_batches;
DROP POLICY IF EXISTS "Members update dispensary stock" ON public.dispensary_batches;
