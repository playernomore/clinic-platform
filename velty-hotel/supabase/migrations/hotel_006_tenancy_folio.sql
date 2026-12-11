-- =============================================================================
-- VELTY Hotel Phase 1: strict tenancy, folios, BIR invoice reference, SC/PWD.
-- Runs after hotel_005_wifi.sql (file names sort in apply order).
--
--   * tenant_id on EVERY hotel table, copied from the row's property by a
--     trigger (callers cannot set another tenant's id) and pinned by a
--     composite foreign key (property_id, tenant_id) -> properties(id,
--     tenant_id). A RESTRICTIVE policy on every table also requires
--     tenant_id IN (SELECT unnest(hotel.my_tenant_ids())), on top of the existing
--     per-property, per-role policies. Writes still go through SECURITY
--     DEFINER RPCs that check membership.
--   * folios: one per booking (created with it). open -> settled at check-out,
--     which REQUIRES a zero balance and the hotel's Manual BIR Sales Invoice
--     reference number. VELTY never issues or numbers BIR invoices: the folio
--     is a Guest Folio Summary, not an official receipt / sales invoice.
--   * folio_payments: a ledger of payments taken at the desk (method +
--     reference). bookings.amount_paid stays the running total.
--   * booking_sc_pwd: one row per Senior Citizen / PWD guest with ONLY
--     full_name, id_type (OSCA / PWD) and id_number. No ID photos.
--   * folio_summary(): everything the 58mm / 80mm / A4 slip prints.
--
-- Idempotent: safe to run twice.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- New tables
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS hotel.folios (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL UNIQUE,
  property_id UUID NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'settled', 'void')),
  bir_invoice_ref TEXT CHECK (bir_invoice_ref IS NULL OR char_length(bir_invoice_ref) BETWEEN 1 AND 40),
  settled_at TIMESTAMPTZ,
  settled_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT folios_booking_fk FOREIGN KEY (booking_id, property_id)
    REFERENCES hotel.bookings(id, property_id) ON DELETE CASCADE,
  CONSTRAINT folios_settled_needs_bir CHECK (status <> 'settled' OR (bir_invoice_ref IS NOT NULL AND settled_at IS NOT NULL)),
  CONSTRAINT folios_bir_ref_unique UNIQUE (property_id, bir_invoice_ref)
);

CREATE TABLE IF NOT EXISTS hotel.folio_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL,
  property_id UUID NOT NULL,
  amount NUMERIC(10,2) NOT NULL CHECK (amount > 0 AND amount <= 1000000),
  method TEXT NOT NULL CHECK (method IN ('cash', 'gcash', 'qr_ph', 'maya', 'card', 'bank')),
  reference TEXT CHECK (char_length(reference) <= 80),
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT folio_payments_booking_fk FOREIGN KEY (booking_id, property_id)
    REFERENCES hotel.bookings(id, property_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_folio_payments_booking ON hotel.folio_payments(booking_id);

CREATE TABLE IF NOT EXISTS hotel.booking_sc_pwd (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL,
  property_id UUID NOT NULL,
  full_name TEXT NOT NULL CHECK (char_length(full_name) BETWEEN 2 AND 120),
  id_type TEXT NOT NULL CHECK (id_type IN ('OSCA', 'PWD')),
  id_number TEXT NOT NULL CHECK (char_length(id_number) BETWEEN 3 AND 40),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT booking_sc_pwd_booking_fk FOREIGN KEY (booking_id, property_id)
    REFERENCES hotel.bookings(id, property_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_booking_sc_pwd_booking ON hotel.booking_sc_pwd(booking_id);

-- Folio charge types: room-adjacent extras plus the later VELTY Dine sync.
ALTER TABLE hotel.folio_charges DROP CONSTRAINT IF EXISTS folio_charges_charge_type_check;
ALTER TABLE hotel.folio_charges ADD CONSTRAINT folio_charges_charge_type_check
  CHECK (charge_type IN ('extra_pax', 'minibar', 'restaurant', 'damage_deposit', 'dine', 'other'));

-- -----------------------------------------------------------------------------
-- Tenancy
-- -----------------------------------------------------------------------------

-- Tenants the signed-in user may see: VELTY Admin's own membership list plus
-- the tenants of the properties they are active staff at.
CREATE OR REPLACE FUNCTION hotel.my_tenant_ids()
RETURNS UUID[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN '{}'; END IF;
  RETURN ARRAY(
    SELECT DISTINCT t FROM unnest(
      coalesce(core.current_tenant_ids(), '{}'::uuid[])
      || ARRAY(SELECT p.tenant_id FROM hotel.property_members m
                 JOIN hotel.properties p ON p.id = m.property_id
                WHERE m.user_id = auth.uid() AND m.is_active)
    ) AS t
  );
END $$;
REVOKE ALL ON FUNCTION hotel.my_tenant_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION hotel.my_tenant_ids() TO authenticated, service_role;

-- Copies tenant_id from the row's property; whatever the caller sent is ignored.
CREATE OR REPLACE FUNCTION hotel.set_tenant_from_property()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
BEGIN
  SELECT tenant_id INTO NEW.tenant_id FROM hotel.properties WHERE id = NEW.property_id;
  IF NEW.tenant_id IS NULL THEN RAISE EXCEPTION 'property_not_found' USING ERRCODE = 'P0002'; END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION hotel.set_tenant_from_channel()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
BEGIN
  SELECT tenant_id INTO NEW.tenant_id FROM hotel.chat_channels WHERE id = NEW.channel_id;
  IF NEW.tenant_id IS NULL THEN RAISE EXCEPTION 'channel_not_found' USING ERRCODE = 'P0002'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION hotel.set_tenant_from_property() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION hotel.set_tenant_from_channel() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE t TEXT;
BEGIN
  -- Tables keyed by property_id.
  FOREACH t IN ARRAY ARRAY['property_members', 'room_types', 'rooms', 'bookings', 'folio_charges', 'folios',
                           'folio_payments', 'booking_sc_pwd', 'chat_channels', 'chat_messages', 'staff_files',
                           'wifi_settings', 'wifi_logins', 'wifi_router_keys'] LOOP
    EXECUTE format('ALTER TABLE hotel.%I ADD COLUMN IF NOT EXISTS tenant_id UUID', t);
    EXECUTE format('UPDATE hotel.%I x SET tenant_id = p.tenant_id FROM hotel.properties p
                     WHERE p.id = x.property_id AND x.tenant_id IS DISTINCT FROM p.tenant_id', t);
    EXECUTE format('ALTER TABLE hotel.%I ALTER COLUMN tenant_id SET NOT NULL', t);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON hotel.%I(tenant_id)', 'idx_' || t || '_tenant', t);
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = t || '_tenant_fk'
                   AND conrelid = format('hotel.%I', t)::regclass) THEN
      EXECUTE format('ALTER TABLE hotel.%I ADD CONSTRAINT %I FOREIGN KEY (property_id, tenant_id)
                      REFERENCES hotel.properties(id, tenant_id) ON DELETE CASCADE ON UPDATE CASCADE',
                     t, t || '_tenant_fk');
    END IF;
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_tenant ON hotel.%I', t, t);
    EXECUTE format('CREATE TRIGGER trg_%s_tenant BEFORE INSERT OR UPDATE OF property_id, tenant_id ON hotel.%I
                    FOR EACH ROW EXECUTE FUNCTION hotel.set_tenant_from_property()', t, t);
  END LOOP;

  -- chat_reads has no property_id: it takes the tenant of its channel.
  ALTER TABLE hotel.chat_reads ADD COLUMN IF NOT EXISTS tenant_id UUID;
  UPDATE hotel.chat_reads r SET tenant_id = c.tenant_id FROM hotel.chat_channels c
   WHERE c.id = r.channel_id AND r.tenant_id IS DISTINCT FROM c.tenant_id;
  ALTER TABLE hotel.chat_reads ALTER COLUMN tenant_id SET NOT NULL;
  DROP TRIGGER IF EXISTS trg_chat_reads_tenant ON hotel.chat_reads;
  CREATE TRIGGER trg_chat_reads_tenant BEFORE INSERT OR UPDATE OF channel_id, tenant_id ON hotel.chat_reads
    FOR EACH ROW EXECUTE FUNCTION hotel.set_tenant_from_channel();

  -- RLS on, plus the restrictive tenant fence, on every table (properties too).
  FOREACH t IN ARRAY ARRAY['properties', 'property_members', 'room_types', 'rooms', 'bookings', 'folio_charges',
                           'folios', 'folio_payments', 'booking_sc_pwd', 'chat_channels', 'chat_messages',
                           'chat_reads', 'staff_files', 'wifi_settings', 'wifi_logins', 'wifi_router_keys'] LOOP
    EXECUTE format('ALTER TABLE hotel.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON hotel.%I', t || '_tenant_fence', t);
    EXECUTE format('CREATE POLICY %I ON hotel.%I AS RESTRICTIVE FOR ALL TO authenticated
                    USING (tenant_id IN (SELECT unnest(hotel.my_tenant_ids())))
                    WITH CHECK (tenant_id IN (SELECT unnest(hotel.my_tenant_ids())))', t || '_tenant_fence', t);
  END LOOP;
END $$;

-- Read policies for the new tables (writes only through the RPCs below).
DROP POLICY IF EXISTS folios_member_select ON hotel.folios;
CREATE POLICY folios_member_select ON hotel.folios FOR SELECT TO authenticated
  USING (hotel.is_property_member(property_id));
DROP POLICY IF EXISTS folio_payments_member_select ON hotel.folio_payments;
CREATE POLICY folio_payments_member_select ON hotel.folio_payments FOR SELECT TO authenticated
  USING (hotel.property_role(property_id) IN ('owner', 'manager', 'frontdesk'));
DROP POLICY IF EXISTS booking_sc_pwd_desk_select ON hotel.booking_sc_pwd;
CREATE POLICY booking_sc_pwd_desk_select ON hotel.booking_sc_pwd FOR SELECT TO authenticated
  USING (hotel.property_role(property_id) IN ('owner', 'manager', 'frontdesk'));

-- -----------------------------------------------------------------------------
-- Folio lifecycle
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION hotel.open_folio_for_booking()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
BEGIN
  INSERT INTO hotel.folios (booking_id, property_id) VALUES (NEW.id, NEW.property_id)
  ON CONFLICT (booking_id) DO NOTHING;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION hotel.open_folio_for_booking() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_bookings_open_folio ON hotel.bookings;
CREATE TRIGGER trg_bookings_open_folio AFTER INSERT ON hotel.bookings
  FOR EACH ROW EXECUTE FUNCTION hotel.open_folio_for_booking();

INSERT INTO hotel.folios (booking_id, property_id)
SELECT b.id, b.property_id FROM hotel.bookings b
 WHERE NOT EXISTS (SELECT 1 FROM hotel.folios f WHERE f.booking_id = b.id);

-- Room total after SC/PWD + extras - payments.
CREATE OR REPLACE FUNCTION hotel.folio_balance(p_booking_id UUID)
RETURNS NUMERIC LANGUAGE sql STABLE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
  SELECT round(coalesce(b.net_total, 0)
               + coalesce((SELECT sum(c.amount) FROM hotel.folio_charges c WHERE c.booking_id = b.id), 0)
               - coalesce(b.amount_paid, 0), 2)
    FROM hotel.bookings b WHERE b.id = p_booking_id;
$$;
REVOKE ALL ON FUNCTION hotel.folio_balance(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION hotel.vh_payment_method(p_method TEXT)
RETURNS TEXT LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF p_method IS NULL OR p_method NOT IN ('cash', 'gcash', 'qr_ph', 'maya', 'card', 'bank') THEN
    RAISE EXCEPTION 'invalid_method' USING ERRCODE = '22023';
  END IF;
  RETURN p_method;
END $$;

-- A payment taken at the desk while the folio is open.
CREATE OR REPLACE FUNCTION hotel.add_folio_payment(
  p_booking_id UUID, p_amount NUMERIC, p_method TEXT, p_reference TEXT DEFAULT NULL
) RETURNS hotel.folio_payments LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE
  v_booking hotel.bookings := hotel.vh_load_booking(p_booking_id, ARRAY['owner', 'manager', 'frontdesk']);
  v_row hotel.folio_payments;
BEGIN
  IF v_booking.status NOT IN ('confirmed', 'checked_in') THEN RAISE EXCEPTION 'invalid_status' USING ERRCODE = 'P0001'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount > 1000000 THEN RAISE EXCEPTION 'invalid_amount' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM hotel.folios WHERE booking_id = v_booking.id AND status <> 'open') THEN
    RAISE EXCEPTION 'folio_closed' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO hotel.folio_payments (booking_id, property_id, amount, method, reference, created_by)
  VALUES (v_booking.id, v_booking.property_id, round(p_amount, 2), hotel.vh_payment_method(p_method),
          nullif(btrim(coalesce(p_reference, '')), ''), auth.uid())
  RETURNING * INTO v_row;
  UPDATE hotel.bookings SET amount_paid = coalesce(amount_paid, 0) + v_row.amount WHERE id = v_booking.id;
  RETURN v_row;
END $$;

-- Pro-rated SC/PWD discount on the room total (formula in hotel_001_init.sql).
-- p_ids: one {"full_name", "id_type": "OSCA"|"PWD", "id_number"} per
-- discounted guest; nothing else is stored (BIR needs these on the invoice).
DROP FUNCTION IF EXISTS hotel.apply_sc_pwd_discount(UUID, INT, JSONB);
CREATE FUNCTION hotel.apply_sc_pwd_discount(p_booking_id UUID, p_sc_pwd_count INT, p_ids JSONB)
RETURNS hotel.bookings LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE
  v_row hotel.bookings := hotel.vh_load_booking(p_booking_id, ARRAY['owner', 'manager', 'frontdesk']);
  v_vat BOOLEAN;
  v_calc RECORD;
  v_count INT := coalesce(p_sc_pwd_count, 0);
BEGIN
  IF v_row.status NOT IN ('pending_deposit', 'confirmed', 'checked_in') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM hotel.folios WHERE booking_id = v_row.id AND status <> 'open') THEN
    RAISE EXCEPTION 'folio_closed' USING ERRCODE = 'P0001';
  END IF;
  IF v_count < 0 OR v_count > v_row.adults + v_row.children THEN
    RAISE EXCEPTION 'invalid_guest_count' USING ERRCODE = '22023';
  END IF;
  IF v_count > 0 AND (p_ids IS NULL OR jsonb_typeof(p_ids) <> 'array' OR jsonb_array_length(p_ids) <> v_count
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_ids) e
                WHERE jsonb_typeof(e) <> 'object'
                   OR char_length(btrim(coalesce(e ->> 'full_name', ''))) NOT BETWEEN 2 AND 120
                   OR coalesce(e ->> 'id_type', '') NOT IN ('OSCA', 'PWD')
                   OR char_length(btrim(coalesce(e ->> 'id_number', ''))) NOT BETWEEN 3 AND 40)) THEN
    RAISE EXCEPTION 'ids_required' USING ERRCODE = '22023';
  END IF;
  SELECT is_vat_registered INTO v_vat FROM hotel.properties WHERE id = v_row.property_id;
  SELECT * INTO v_calc FROM hotel.compute_room_bill(v_row.gross_room_total, v_row.adults + v_row.children, v_count, v_vat);
  DELETE FROM hotel.booking_sc_pwd WHERE booking_id = v_row.id;
  IF v_count > 0 THEN
    INSERT INTO hotel.booking_sc_pwd (booking_id, property_id, full_name, id_type, id_number)
    SELECT v_row.id, v_row.property_id, btrim(e ->> 'full_name'), e ->> 'id_type', upper(btrim(e ->> 'id_number'))
      FROM jsonb_array_elements(p_ids) e;
  END IF;
  UPDATE hotel.bookings
     SET sc_pwd_count = v_count,
         vat_exempt_deduction = v_calc.vat_exempt_deduction,
         sc_pwd_discount = v_calc.sc_pwd_discount,
         net_total = v_calc.net_total
   WHERE id = v_row.id RETURNING * INTO v_row;
  RETURN v_row;
END $$;

-- Check-out: takes the last payment, requires a zero balance and the hotel's
-- Manual BIR Sales Invoice reference, settles the folio, and sends the room
-- to housekeeping as dirty.
DROP FUNCTION IF EXISTS hotel.check_out_booking(UUID, NUMERIC);
DROP FUNCTION IF EXISTS hotel.check_out_booking(UUID, NUMERIC, TEXT, TEXT, TEXT);
CREATE FUNCTION hotel.check_out_booking(
  p_booking_id UUID, p_payment NUMERIC DEFAULT 0, p_method TEXT DEFAULT 'cash',
  p_reference TEXT DEFAULT NULL, p_bir_invoice_ref TEXT DEFAULT NULL
) RETURNS hotel.bookings LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE
  v_row hotel.bookings := hotel.vh_load_booking(p_booking_id, ARRAY['owner', 'manager', 'frontdesk']);
  v_ref TEXT := upper(btrim(coalesce(p_bir_invoice_ref, '')));
BEGIN
  IF v_row.status <> 'checked_in' THEN RAISE EXCEPTION 'invalid_status' USING ERRCODE = 'P0001'; END IF;
  IF coalesce(p_payment, 0) < 0 THEN RAISE EXCEPTION 'invalid_amount' USING ERRCODE = '22023'; END IF;
  IF char_length(v_ref) NOT BETWEEN 1 AND 40 THEN RAISE EXCEPTION 'bir_invoice_ref_required' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM hotel.folios WHERE property_id = v_row.property_id AND bir_invoice_ref = v_ref) THEN
    RAISE EXCEPTION 'bir_invoice_ref_used' USING ERRCODE = 'P0001';
  END IF;
  IF coalesce(p_payment, 0) > 0 THEN
    PERFORM hotel.add_folio_payment(v_row.id, p_payment, p_method, p_reference);
  END IF;
  IF hotel.folio_balance(v_row.id) > 0 THEN RAISE EXCEPTION 'balance_due' USING ERRCODE = 'P0001'; END IF;
  UPDATE hotel.folios SET status = 'settled', bir_invoice_ref = v_ref, settled_at = now(), settled_by = auth.uid()
   WHERE booking_id = v_row.id;
  UPDATE hotel.bookings SET status = 'checked_out', checked_out_at = now() WHERE id = v_row.id RETURNING * INTO v_row;
  UPDATE hotel.rooms SET housekeeping_status = 'dirty' WHERE id = v_row.room_id;
  RETURN v_row;
END $$;

-- A cancelled booking voids its folio.
CREATE OR REPLACE FUNCTION hotel.void_folio_on_cancel()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
BEGIN
  IF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled' THEN
    UPDATE hotel.folios SET status = 'void' WHERE booking_id = NEW.id AND status = 'open';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION hotel.void_folio_on_cancel() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_bookings_void_folio ON hotel.bookings;
CREATE TRIGGER trg_bookings_void_folio AFTER UPDATE OF status ON hotel.bookings
  FOR EACH ROW EXECUTE FUNCTION hotel.void_folio_on_cancel();

-- Everything the Guest Folio Summary slip prints (front desk only).
CREATE OR REPLACE FUNCTION hotel.folio_summary(p_booking_id UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE v_b hotel.bookings; v_out JSONB;
BEGIN
  SELECT * INTO v_b FROM hotel.bookings WHERE id = p_booking_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'booking_not_found' USING ERRCODE = 'P0002'; END IF;
  PERFORM hotel.vh_guard(v_b.property_id, ARRAY['owner', 'manager', 'frontdesk']);
  SELECT jsonb_build_object(
    'property', jsonb_build_object('name', p.name, 'address', p.address, 'tin', p.tin,
                                   'is_vat_registered', p.is_vat_registered),
    'booking', jsonb_build_object('code', v_b.booking_code, 'guest_name', v_b.guest_name,
                                  'check_in_date', v_b.check_in_date, 'check_out_date', v_b.check_out_date,
                                  'adults', v_b.adults, 'children', v_b.children, 'status', v_b.status,
                                  'room_number', r.room_number, 'room_type', t.name,
                                  'nights', v_b.check_out_date - v_b.check_in_date),
    'totals', jsonb_build_object('gross_room_total', v_b.gross_room_total,
                                 'vat_exempt_deduction', v_b.vat_exempt_deduction,
                                 'sc_pwd_discount', v_b.sc_pwd_discount, 'net_room_total', v_b.net_total,
                                 'charges_total', coalesce((SELECT sum(amount) FROM hotel.folio_charges WHERE booking_id = v_b.id), 0),
                                 'amount_paid', v_b.amount_paid, 'balance', hotel.folio_balance(v_b.id)),
    'charges', coalesce((SELECT jsonb_agg(jsonb_build_object('description', c.description, 'type', c.charge_type,
                                                             'amount', c.amount, 'at', c.created_at) ORDER BY c.created_at)
                           FROM hotel.folio_charges c WHERE c.booking_id = v_b.id), '[]'::jsonb),
    'payments', coalesce((SELECT jsonb_agg(jsonb_build_object('method', fp.method, 'reference', fp.reference,
                                                              'amount', fp.amount, 'at', fp.created_at) ORDER BY fp.created_at)
                            FROM hotel.folio_payments fp WHERE fp.booking_id = v_b.id), '[]'::jsonb),
    'sc_pwd', coalesce((SELECT jsonb_agg(jsonb_build_object('full_name', s.full_name, 'id_type', s.id_type,
                                                            'id_number', s.id_number) ORDER BY s.created_at)
                          FROM hotel.booking_sc_pwd s WHERE s.booking_id = v_b.id), '[]'::jsonb),
    'folio', jsonb_build_object('status', f.status, 'bir_invoice_ref', f.bir_invoice_ref, 'settled_at', f.settled_at)
  ) INTO v_out
  FROM hotel.properties p
  LEFT JOIN hotel.rooms r ON r.id = v_b.room_id
  LEFT JOIN hotel.room_types t ON t.id = v_b.room_type_id
  LEFT JOIN hotel.folios f ON f.booking_id = v_b.id
  WHERE p.id = v_b.property_id;
  RETURN v_out;
END $$;

-- -----------------------------------------------------------------------------
-- Privileges
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION hotel.vh_payment_method(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION hotel.add_folio_payment(UUID, NUMERIC, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION hotel.apply_sc_pwd_discount(UUID, INT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION hotel.check_out_booking(UUID, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION hotel.folio_summary(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION hotel.add_folio_payment(UUID, NUMERIC, TEXT, TEXT),
  hotel.apply_sc_pwd_discount(UUID, INT, JSONB), hotel.check_out_booking(UUID, NUMERIC, TEXT, TEXT, TEXT),
  hotel.folio_summary(UUID)
  TO authenticated, service_role;

-- Old columns from before Phase 1 (fresh installs never had them).
ALTER TABLE hotel.bookings DROP COLUMN IF EXISTS osca_pwd_ids;
ALTER TABLE hotel.bookings DROP COLUMN IF EXISTS guest_id_r2_key;

-- Realtime: the front desk sees a folio settle on another device.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables
                     WHERE pubname = 'supabase_realtime' AND schemaname = 'hotel' AND tablename = 'folios') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE hotel.folios;
  END IF;
END $$;
