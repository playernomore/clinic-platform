-- =============================================================================
-- VELTY Hotel: initial schema.
--
--   * properties, property_members (staff), room_types, rooms, bookings,
--     folio_charges. Every row carries property_id; RLS lets a signed-in staff
--     member read only the properties they belong to.
--   * Writes go through SECURITY DEFINER RPCs that check membership, so the
--     front desk cannot skip a status transition (e.g. check out a booking
--     that never checked in).
--   * Double-booking protection is two layers deep:
--       1. check_room_availability() takes a per-room transaction advisory lock
--          before it looks, so every write RPC that calls it (verify deposit,
--          walk-in, check-in) is serialised per room.
--       2. The bookings_no_overlap exclusion constraint makes overlapping
--          confirmed / checked_in stays on one room impossible, whatever path
--          the write takes.
--   * Senior Citizen / PWD room math (RA 9994 / RA 10754), pro-rated per head:
--       share         = gross_room_total * sc_pwd_count / total_guests
--       base          = share / 1.12           (VAT-registered properties only)
--       vat_exempt    = share - base
--       discount      = base * 20%
--       net_total     = gross_room_total - vat_exempt - discount
--     Each step rounds to centavos. src/lib/pricing.ts mirrors this exactly.
--   * Realtime publication on rooms and bookings (front desk + housekeeping).
--   * Tenancy (tenant_id), folios + BIR invoice ref, SC/PWD entries and
--     package limits are added by hotel_006 and hotel_007. Check-out, the
--     SC/PWD discount and storage reservation live there.
--
-- Idempotent: safe to run twice.
-- =============================================================================

CREATE SCHEMA IF NOT EXISTS extensions;
-- Every VELTY Hotel object lives in the `hotel` schema (app_slug 'hotel').
-- Supabase: add `hotel` to Settings > API > Exposed schemas.
CREATE SCHEMA IF NOT EXISTS hotel;
GRANT USAGE ON SCHEMA hotel TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA hotel GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated, service_role;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS hotel.properties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$'),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  property_type TEXT NOT NULL DEFAULT 'hotel' CHECK (property_type IN ('hotel', 'resort', 'transient')),
  address TEXT,
  tin TEXT,
  dot_accreditation_no TEXT,
  check_in_time TIME DEFAULT '14:00',
  check_out_time TIME DEFAULT '12:00',
  storage_used_bytes BIGINT NOT NULL DEFAULT 0 CHECK (storage_used_bytes >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Beyond the base spec: deposit settings shown on the booking page, and whether
-- the 12% VAT is removed before the SC/PWD 20% (non-VAT properties skip it).
ALTER TABLE hotel.properties
  ADD COLUMN IF NOT EXISTS is_vat_registered BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS deposit_percent INT NOT NULL DEFAULT 50 CHECK (deposit_percent BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS payment_instructions TEXT CHECK (char_length(payment_instructions) <= 2000);

-- Tenancy: a tenant is one VELTY customer account (core.tenants, owned by
-- VELTY Admin). A property belongs to one tenant; Package C allows two.
-- Every other hotel table copies tenant_id from its property (hotel_006).
ALTER TABLE hotel.properties ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES core.tenants(id) ON DELETE RESTRICT;
ALTER TABLE hotel.properties ALTER COLUMN tenant_id SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_properties_tenant ON hotel.properties(tenant_id);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'properties_id_tenant'
                 AND conrelid = 'hotel.properties'::regclass) THEN
    ALTER TABLE hotel.properties ADD CONSTRAINT properties_id_tenant UNIQUE (id, tenant_id);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS hotel.property_members (
  property_id UUID NOT NULL REFERENCES hotel.properties(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'frontdesk' CHECK (role IN ('owner', 'manager', 'frontdesk', 'housekeeping')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (property_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_property_members_user ON hotel.property_members(user_id);

CREATE TABLE IF NOT EXISTS hotel.room_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES hotel.properties(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  base_capacity INT NOT NULL DEFAULT 2 CHECK (base_capacity >= 1),
  max_capacity INT NOT NULL DEFAULT 2,
  weekday_rate NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (weekday_rate >= 0),
  weekend_rate NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (weekend_rate >= 0),
  extra_pax_rate NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (extra_pax_rate >= 0),
  photos_r2_keys JSONB NOT NULL DEFAULT '[]'::jsonb,
  ical_export_token TEXT UNIQUE DEFAULT encode(extensions.gen_random_bytes(24), 'hex'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT room_types_capacity CHECK (max_capacity >= base_capacity),
  CONSTRAINT room_types_id_property UNIQUE (id, property_id)
);
CREATE INDEX IF NOT EXISTS idx_room_types_property ON hotel.room_types(property_id);

CREATE TABLE IF NOT EXISTS hotel.rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES hotel.properties(id) ON DELETE CASCADE,
  room_type_id UUID NOT NULL,
  room_number TEXT NOT NULL CHECK (char_length(room_number) BETWEEN 1 AND 40),
  housekeeping_status TEXT NOT NULL DEFAULT 'clean'
    CHECK (housekeeping_status IN ('clean', 'dirty', 'inspecting', 'maintenance')),
  ical_import_url TEXT CHECK (ical_import_url IS NULL OR ical_import_url ~ '^https://'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT rooms_type_fk FOREIGN KEY (room_type_id, property_id)
    REFERENCES hotel.room_types(id, property_id) ON DELETE RESTRICT,
  CONSTRAINT rooms_number_unique UNIQUE (property_id, room_number),
  CONSTRAINT rooms_id_property UNIQUE (id, property_id)
);
CREATE INDEX IF NOT EXISTS idx_rooms_type ON hotel.rooms(room_type_id);

CREATE TABLE IF NOT EXISTS hotel.bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES hotel.properties(id) ON DELETE CASCADE,
  booking_code TEXT UNIQUE,
  room_id UUID,
  room_type_id UUID,
  guest_name TEXT CHECK (char_length(guest_name) <= 120),
  guest_email TEXT CHECK (char_length(guest_email) <= 254),
  guest_phone TEXT CHECK (char_length(guest_phone) <= 40),
  guest_nationality TEXT DEFAULT 'Philippines' CHECK (char_length(guest_nationality) <= 60),
  check_in_date DATE NOT NULL,
  check_out_date DATE NOT NULL,
  adults INT DEFAULT 2 CHECK (adults >= 1),
  children INT DEFAULT 0 CHECK (children >= 0),
  sc_pwd_count INT DEFAULT 0 CHECK (sc_pwd_count >= 0),
  source TEXT DEFAULT 'direct_web'
    CHECK (source IN ('direct_web', 'walk_in', 'fb_viber', 'airbnb_ical', 'agoda_ical')),
  status TEXT DEFAULT 'pending_deposit'
    CHECK (status IN ('pending_deposit', 'confirmed', 'checked_in', 'checked_out', 'cancelled')),
  deposit_receipt_r2_key TEXT,
  gross_room_total NUMERIC(10,2),
  vat_exempt_deduction NUMERIC(10,2),
  sc_pwd_discount NUMERIC(10,2),
  net_total NUMERIC(10,2),
  amount_paid NUMERIC(10,2) DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT bookings_dates CHECK (check_out_date > check_in_date),
  CONSTRAINT bookings_sc_count CHECK (sc_pwd_count <= adults + children),
  CONSTRAINT bookings_room_fk FOREIGN KEY (room_id, property_id)
    REFERENCES hotel.rooms(id, property_id) ON DELETE RESTRICT,
  CONSTRAINT bookings_room_type_fk FOREIGN KEY (room_type_id, property_id)
    REFERENCES hotel.room_types(id, property_id) ON DELETE RESTRICT,
  CONSTRAINT bookings_id_property UNIQUE (id, property_id)
);
ALTER TABLE hotel.bookings
  ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS checked_out_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_bookings_property_dates ON hotel.bookings(property_id, check_in_date, check_out_date);
CREATE INDEX IF NOT EXISTS idx_bookings_room ON hotel.bookings(room_id);

-- Layer 2 of double-booking protection (see header).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_no_overlap'
                 AND conrelid = 'hotel.bookings'::regclass) THEN
    ALTER TABLE hotel.bookings ADD CONSTRAINT bookings_no_overlap EXCLUDE USING gist (
      room_id WITH =,
      daterange(check_in_date, check_out_date, '[)') WITH &&
    ) WHERE (status IN ('confirmed', 'checked_in') AND room_id IS NOT NULL);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS hotel.folio_charges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL,
  property_id UUID NOT NULL,
  description TEXT NOT NULL CHECK (char_length(description) BETWEEN 1 AND 120),
  amount NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  charge_type TEXT NOT NULL CHECK (charge_type IN ('extra_pax', 'minibar', 'restaurant', 'damage_deposit')),
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT folio_booking_fk FOREIGN KEY (booking_id, property_id)
    REFERENCES hotel.bookings(id, property_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_folio_booking ON hotel.folio_charges(booking_id);

-- -----------------------------------------------------------------------------
-- Membership helpers
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION hotel.is_property_member(p_property_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM hotel.property_members
    WHERE property_id = p_property_id AND user_id = auth.uid() AND is_active
  );
$$;

CREATE OR REPLACE FUNCTION hotel.property_role(p_property_id UUID)
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
  SELECT role FROM hotel.property_members
  WHERE property_id = p_property_id AND user_id = auth.uid() AND is_active;
$$;

CREATE OR REPLACE FUNCTION hotel.vh_guard(p_property_id UUID, p_roles TEXT[] DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE v_role TEXT := hotel.property_role(p_property_id);
BEGIN
  IF v_role IS NULL OR (p_roles IS NOT NULL AND NOT v_role = ANY (p_roles)) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- Packages (central tier checks). The source of truth is VELTY Admin:
-- core.tenant_subscription() + core.plan_limits(). No subscription row yet
-- means Package A limits on a trial. Add-ons: ical_sync, dot_reports,
-- extra_room_blocks (+10 rooms each), sms_credits.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION hotel.entitlements(p_tenant_id UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE
  v_tier TEXT := 'A'; v_cycle TEXT := 'monthly'; v_status TEXT := 'trial';
  v_paid TIMESTAMPTZ; v_addons JSONB := '{}'::jsonb; v_limits JSONB;
BEGIN
  IF p_tenant_id IS NULL THEN RETURN NULL; END IF;
  SELECT s.tier, s.billing_cycle, s.status, s.paid_until, coalesce(s.add_ons, '{}'::jsonb)
    INTO v_tier, v_cycle, v_status, v_paid, v_addons
    FROM core.tenant_subscription(p_tenant_id, 'hotel') s LIMIT 1;
  IF NOT FOUND THEN v_tier := 'A'; v_cycle := 'monthly'; v_status := 'trial'; v_addons := '{}'::jsonb; END IF;
  v_limits := core.plan_limits('hotel', v_tier);
  IF v_limits IS NULL THEN RAISE EXCEPTION 'unknown_plan' USING ERRCODE = 'P0001'; END IF;
  RETURN v_limits || jsonb_build_object(
    'tier', v_tier, 'billing_cycle', v_cycle, 'status', v_status, 'paid_until', v_paid,
    'max_rooms', (v_limits ->> 'max_rooms')::int + 10 * greatest(coalesce((v_addons ->> 'extra_room_blocks')::int, 0), 0),
    'ical_sync', coalesce((v_limits ->> 'ical_sync')::boolean, FALSE) OR coalesce((v_addons ->> 'ical_sync')::boolean, FALSE),
    'dot_reports', coalesce((v_limits ->> 'dot_reports')::boolean, FALSE) OR coalesce((v_addons ->> 'dot_reports')::boolean, FALSE),
    'storage_bytes', (v_limits ->> 'storage_gb')::bigint * 1073741824,
    'sms_credits', greatest(coalesce((v_addons ->> 'sms_credits')::int, 0), 0),
    'can_write', v_status <> 'suspended'
  );
END $$;

CREATE OR REPLACE FUNCTION hotel.entitled(p_tenant_id UUID, p_feature TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
BEGIN
  RETURN coalesce((hotel.entitlements(p_tenant_id) ->> p_feature)::boolean, FALSE);
END $$;

-- Refuses writes for a suspended subscription (staff keep read + export).
CREATE OR REPLACE FUNCTION hotel.require_active(p_property_id UUID)
RETURNS VOID LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
BEGIN
  IF NOT hotel.entitled((SELECT tenant_id FROM hotel.properties WHERE id = p_property_id), 'can_write') THEN
    RAISE EXCEPTION 'subscription_suspended' USING ERRCODE = 'P0001';
  END IF;
END $$;

REVOKE ALL ON FUNCTION hotel.entitlements(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION hotel.entitled(UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION hotel.require_active(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION hotel.entitlements(UUID), hotel.entitled(UUID, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION hotel.manila_today()
RETURNS DATE LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'Asia/Manila')::date $$;

-- -----------------------------------------------------------------------------
-- Pricing
-- -----------------------------------------------------------------------------

-- Nightly room total: Friday and Saturday nights use weekend_rate, every other
-- night weekday_rate, plus extra_pax_rate per night per guest above base_capacity.
CREATE OR REPLACE FUNCTION hotel.quote_room_stay(
  p_room_type_id UUID, p_check_in DATE, p_check_out DATE, p_adults INT, p_children INT
) RETURNS NUMERIC LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE
  v_type hotel.room_types;
  v_guests INT := coalesce(p_adults, 0) + coalesce(p_children, 0);
  v_total NUMERIC := 0;
BEGIN
  SELECT * INTO v_type FROM hotel.room_types WHERE id = p_room_type_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'room_type_not_found' USING ERRCODE = 'P0002'; END IF;
  IF p_check_in IS NULL OR p_check_out IS NULL OR p_check_out <= p_check_in THEN
    RAISE EXCEPTION 'invalid_dates' USING ERRCODE = '22023';
  END IF;
  IF coalesce(p_adults, 0) < 1 OR v_guests > v_type.max_capacity THEN
    RAISE EXCEPTION 'over_capacity' USING ERRCODE = '22023';
  END IF;
  SELECT coalesce(sum(
           CASE WHEN extract(isodow FROM d) IN (5, 6) THEN v_type.weekend_rate ELSE v_type.weekday_rate END
           + greatest(v_guests - v_type.base_capacity, 0) * v_type.extra_pax_rate
         ), 0)
    INTO v_total
    FROM generate_series(p_check_in, p_check_out - 1, interval '1 day') AS d;
  RETURN round(v_total, 2);
END $$;

-- Senior Citizen / PWD room discount, pro-rated per head (formula in header).
CREATE OR REPLACE FUNCTION hotel.compute_room_bill(
  p_gross NUMERIC, p_total_guests INT, p_sc_pwd_count INT, p_vat_registered BOOLEAN DEFAULT TRUE,
  OUT vat_exempt_deduction NUMERIC, OUT sc_pwd_discount NUMERIC, OUT net_total NUMERIC
) LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE v_share NUMERIC; v_base NUMERIC;
BEGIN
  IF p_gross IS NULL OR p_gross < 0 THEN RAISE EXCEPTION 'invalid_amount' USING ERRCODE = '22023'; END IF;
  IF coalesce(p_total_guests, 0) < 1 OR coalesce(p_sc_pwd_count, 0) < 0 OR p_sc_pwd_count > p_total_guests THEN
    RAISE EXCEPTION 'invalid_guest_count' USING ERRCODE = '22023';
  END IF;
  v_share := round(p_gross * p_sc_pwd_count / p_total_guests, 2);
  v_base := CASE WHEN p_vat_registered THEN round(v_share / 1.12, 2) ELSE v_share END;
  vat_exempt_deduction := v_share - v_base;
  sc_pwd_discount := round(v_base * 0.20, 2);
  net_total := round(p_gross, 2) - vat_exempt_deduction - sc_pwd_discount;
END $$;

-- -----------------------------------------------------------------------------
-- Availability
-- -----------------------------------------------------------------------------

-- Layer 1 of double-booking protection. Takes a per-room advisory lock held to
-- the end of the caller's transaction, then reports whether the room is free of
-- confirmed / checked_in stays for [p_check_in, p_check_out). Called on its own
-- it is a plain check; called inside a write RPC it serialises that write.
CREATE OR REPLACE FUNCTION hotel.check_room_availability(
  p_room_id UUID, p_check_in DATE, p_check_out DATE, p_exclude_booking_id UUID DEFAULT NULL
) RETURNS BOOLEAN LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE v_property UUID;
BEGIN
  SELECT property_id INTO v_property FROM hotel.rooms WHERE id = p_room_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'room_not_found' USING ERRCODE = 'P0002'; END IF;
  -- Staff may ask about their own rooms; the service role (Pages Functions) may ask about any.
  IF auth.uid() IS NOT NULL AND NOT hotel.is_property_member(v_property) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_check_in IS NULL OR p_check_out IS NULL OR p_check_out <= p_check_in THEN
    RAISE EXCEPTION 'invalid_dates' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('velty_room:' || p_room_id::text, 0));
  RETURN NOT EXISTS (
    SELECT 1 FROM hotel.bookings b
    WHERE b.room_id = p_room_id
      AND b.status IN ('confirmed', 'checked_in')
      AND (p_exclude_booking_id IS NULL OR b.id <> p_exclude_booking_id)
      AND daterange(b.check_in_date, b.check_out_date, '[)') && daterange(p_check_in, p_check_out, '[)')
  );
END $$;

-- A recent unpaid web booking holds its room for 24 hours so two guests paying
-- deposits at once cannot both be sold the last room. Front desk verification
-- (the hard check) ignores holds.
CREATE OR REPLACE FUNCTION hotel.room_has_hold(
  p_room_id UUID, p_check_in DATE, p_check_out DATE, p_exclude_booking_id UUID DEFAULT NULL
) RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM hotel.bookings b
    WHERE b.room_id = p_room_id
      AND b.status = 'pending_deposit'
      AND b.created_at > now() - interval '24 hours'
      AND (p_exclude_booking_id IS NULL OR b.id <> p_exclude_booking_id)
      AND daterange(b.check_in_date, b.check_out_date, '[)') && daterange(p_check_in, p_check_out, '[)')
  );
$$;

-- First free room of a type (by room number), locked for the caller's transaction.
CREATE OR REPLACE FUNCTION hotel.pick_free_room(
  p_room_type_id UUID, p_check_in DATE, p_check_out DATE, p_respect_holds BOOLEAN,
  p_exclude_booking_id UUID DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE v_room RECORD;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('velty_room_type:' || p_room_type_id::text, 0));
  FOR v_room IN SELECT id FROM hotel.rooms WHERE room_type_id = p_room_type_id ORDER BY room_number LOOP
    IF hotel.check_room_availability(v_room.id, p_check_in, p_check_out, p_exclude_booking_id)
       AND NOT (p_respect_holds AND hotel.room_has_hold(v_room.id, p_check_in, p_check_out, p_exclude_booking_id)) THEN
      RETURN v_room.id;
    END IF;
  END LOOP;
  RETURN NULL;
END $$;

-- Public search (called by the Pages Function with the service role): room
-- types with how many rooms are free for the stay, and the quoted total.
CREATE OR REPLACE FUNCTION hotel.search_availability(
  p_property_id UUID, p_check_in DATE, p_check_out DATE, p_adults INT, p_children INT
) RETURNS TABLE (
  room_type_id UUID, name TEXT, base_capacity INT, max_capacity INT,
  weekday_rate NUMERIC, weekend_rate NUMERIC, extra_pax_rate NUMERIC,
  photos_r2_keys JSONB, rooms_free INT, gross_total NUMERIC
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE v_guests INT := coalesce(p_adults, 0) + coalesce(p_children, 0);
BEGIN
  IF p_check_in IS NULL OR p_check_out IS NULL OR p_check_out <= p_check_in
     OR p_check_in < hotel.manila_today() OR p_check_out - p_check_in > 30
     OR p_check_in > hotel.manila_today() + 365 THEN
    RAISE EXCEPTION 'invalid_dates' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  SELECT t.id, t.name, t.base_capacity, t.max_capacity, t.weekday_rate, t.weekend_rate, t.extra_pax_rate,
         t.photos_r2_keys,
         (SELECT count(*)::int FROM hotel.rooms r
           WHERE r.room_type_id = t.id
             AND NOT EXISTS (
               SELECT 1 FROM hotel.bookings b
               WHERE b.room_id = r.id
                 AND (b.status IN ('confirmed', 'checked_in')
                      OR (b.status = 'pending_deposit' AND b.created_at > now() - interval '24 hours'))
                 AND daterange(b.check_in_date, b.check_out_date, '[)') && daterange(p_check_in, p_check_out, '[)'))),
         CASE WHEN v_guests BETWEEN 1 AND t.max_capacity AND coalesce(p_adults, 0) >= 1
              THEN hotel.quote_room_stay(t.id, p_check_in, p_check_out, p_adults, p_children) END
    FROM hotel.room_types t
   WHERE t.property_id = p_property_id
   ORDER BY t.weekday_rate, t.name;
END $$;

-- -----------------------------------------------------------------------------
-- Booking writes
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION hotel.new_booking_code()
RETURNS TEXT LANGUAGE sql VOLATILE AS $$
  -- 6 characters from an alphabet without 0/O/1/I.
  SELECT 'VH-' || string_agg(substr('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', 1 + (get_byte(b, i) % 32), 1), '')
    FROM (SELECT extensions.gen_random_bytes(6) AS b) s, generate_series(0, 5) AS i;
$$;

-- Direct web booking (0% commission), service role only: the Pages Function has
-- already stored the deposit screenshot in R2. Starts as pending_deposit with a
-- room held for 24 hours; the SC/PWD discount is applied at the desk once IDs
-- are seen.
CREATE OR REPLACE FUNCTION hotel.create_direct_booking(
  p_property_id UUID, p_room_type_id UUID, p_check_in DATE, p_check_out DATE,
  p_adults INT, p_children INT, p_sc_pwd_count INT,
  p_guest_name TEXT, p_guest_email TEXT, p_guest_phone TEXT, p_guest_nationality TEXT,
  p_deposit_receipt_r2_key TEXT
) RETURNS hotel.bookings LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE
  v_room UUID;
  v_gross NUMERIC;
  v_row hotel.bookings;
  v_name TEXT := btrim(coalesce(p_guest_name, ''));
BEGIN
  PERFORM hotel.require_active(p_property_id);
  IF NOT EXISTS (SELECT 1 FROM hotel.room_types WHERE id = p_room_type_id AND property_id = p_property_id) THEN
    RAISE EXCEPTION 'room_type_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF p_check_in < hotel.manila_today() OR p_check_in > hotel.manila_today() + 365
     OR p_check_out - p_check_in > 30 THEN
    RAISE EXCEPTION 'invalid_dates' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_name) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'invalid_name' USING ERRCODE = '22023'; END IF;
  IF coalesce(p_sc_pwd_count, 0) < 0 OR coalesce(p_sc_pwd_count, 0) > coalesce(p_adults, 0) + coalesce(p_children, 0) THEN
    RAISE EXCEPTION 'invalid_guest_count' USING ERRCODE = '22023';
  END IF;
  IF p_deposit_receipt_r2_key IS NULL
     OR p_deposit_receipt_r2_key NOT LIKE 'properties/' || p_property_id::text || '/deposits/%' THEN
    RAISE EXCEPTION 'receipt_required' USING ERRCODE = '22023';
  END IF;
  v_gross := hotel.quote_room_stay(p_room_type_id, p_check_in, p_check_out, p_adults, p_children);
  v_room := hotel.pick_free_room(p_room_type_id, p_check_in, p_check_out, TRUE);
  IF v_room IS NULL THEN RAISE EXCEPTION 'sold_out' USING ERRCODE = 'P0001'; END IF;

  INSERT INTO hotel.bookings (
    property_id, booking_code, room_id, room_type_id, guest_name, guest_email, guest_phone, guest_nationality,
    check_in_date, check_out_date, adults, children, sc_pwd_count, source, status, deposit_receipt_r2_key,
    gross_room_total, vat_exempt_deduction, sc_pwd_discount, net_total, amount_paid
  ) VALUES (
    p_property_id, hotel.new_booking_code(), v_room, p_room_type_id, v_name,
    nullif(lower(btrim(coalesce(p_guest_email, ''))), ''), nullif(btrim(coalesce(p_guest_phone, '')), ''),
    coalesce(nullif(btrim(coalesce(p_guest_nationality, '')), ''), 'Philippines'),
    p_check_in, p_check_out, p_adults, coalesce(p_children, 0), coalesce(p_sc_pwd_count, 0),
    'direct_web', 'pending_deposit', p_deposit_receipt_r2_key,
    v_gross, 0, 0, v_gross, 0
  ) RETURNING * INTO v_row;
  RETURN v_row;
END $$;

-- Walk-in / Facebook / Viber booking typed in at the desk: confirmed at once.
CREATE OR REPLACE FUNCTION hotel.create_frontdesk_booking(
  p_room_id UUID, p_check_in DATE, p_check_out DATE, p_adults INT, p_children INT,
  p_guest_name TEXT, p_guest_phone TEXT, p_source TEXT DEFAULT 'walk_in', p_amount_paid NUMERIC DEFAULT 0
) RETURNS hotel.bookings LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE
  v_room hotel.rooms;
  v_gross NUMERIC;
  v_row hotel.bookings;
BEGIN
  SELECT * INTO v_room FROM hotel.rooms WHERE id = p_room_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'room_not_found' USING ERRCODE = 'P0002'; END IF;
  PERFORM hotel.vh_guard(v_room.property_id, ARRAY['owner', 'manager', 'frontdesk']);
  PERFORM hotel.require_active(v_room.property_id);
  IF p_source NOT IN ('walk_in', 'fb_viber') THEN RAISE EXCEPTION 'invalid_source' USING ERRCODE = '22023'; END IF;
  IF char_length(btrim(coalesce(p_guest_name, ''))) NOT BETWEEN 2 AND 120 THEN
    RAISE EXCEPTION 'invalid_name' USING ERRCODE = '22023';
  END IF;
  v_gross := hotel.quote_room_stay(v_room.room_type_id, p_check_in, p_check_out, p_adults, p_children);
  IF NOT hotel.check_room_availability(p_room_id, p_check_in, p_check_out) THEN
    RAISE EXCEPTION 'room_unavailable' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO hotel.bookings (
    property_id, booking_code, room_id, room_type_id, guest_name, guest_phone, check_in_date, check_out_date,
    adults, children, source, status, gross_room_total, vat_exempt_deduction, sc_pwd_discount, net_total,
    amount_paid, confirmed_at
  ) VALUES (
    v_room.property_id, hotel.new_booking_code(), p_room_id, v_room.room_type_id, btrim(p_guest_name),
    nullif(btrim(coalesce(p_guest_phone, '')), ''), p_check_in, p_check_out, p_adults, coalesce(p_children, 0),
    p_source, 'confirmed', v_gross, 0, 0, v_gross, greatest(coalesce(p_amount_paid, 0), 0), now()
  ) RETURNING * INTO v_row;
  RETURN v_row;
END $$;

CREATE OR REPLACE FUNCTION hotel.vh_load_booking(p_booking_id UUID, p_roles TEXT[] DEFAULT NULL)
RETURNS hotel.bookings LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE v_row hotel.bookings;
BEGIN
  SELECT * INTO v_row FROM hotel.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'booking_not_found' USING ERRCODE = 'P0002'; END IF;
  PERFORM hotel.vh_guard(v_row.property_id, p_roles);
  RETURN v_row;
END $$;

-- 1-click Verify Deposit: pending_deposit -> confirmed. If the held room was
-- taken meanwhile, moves the guest to another free room of the same type.
CREATE OR REPLACE FUNCTION hotel.verify_deposit(p_booking_id UUID, p_amount_paid NUMERIC)
RETURNS hotel.bookings LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE
  v_row hotel.bookings := hotel.vh_load_booking(p_booking_id, ARRAY['owner', 'manager', 'frontdesk']);
  v_room UUID := v_row.room_id;
BEGIN
  IF v_row.status <> 'pending_deposit' THEN RAISE EXCEPTION 'invalid_status' USING ERRCODE = 'P0001'; END IF;
  IF p_amount_paid IS NULL OR p_amount_paid <= 0 THEN RAISE EXCEPTION 'invalid_amount' USING ERRCODE = '22023'; END IF;
  IF v_room IS NULL OR NOT hotel.check_room_availability(v_room, v_row.check_in_date, v_row.check_out_date, v_row.id) THEN
    v_room := hotel.pick_free_room(v_row.room_type_id, v_row.check_in_date, v_row.check_out_date, FALSE, v_row.id);
  END IF;
  IF v_room IS NULL THEN RAISE EXCEPTION 'room_unavailable' USING ERRCODE = 'P0001'; END IF;
  UPDATE hotel.bookings
     SET status = 'confirmed', room_id = v_room, amount_paid = round(p_amount_paid, 2), confirmed_at = now()
   WHERE id = v_row.id RETURNING * INTO v_row;
  RETURN v_row;
END $$;

CREATE OR REPLACE FUNCTION hotel.check_in_booking(p_booking_id UUID)
RETURNS hotel.bookings LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE v_row hotel.bookings := hotel.vh_load_booking(p_booking_id, ARRAY['owner', 'manager', 'frontdesk']);
BEGIN
  IF v_row.status <> 'confirmed' THEN RAISE EXCEPTION 'invalid_status' USING ERRCODE = 'P0001'; END IF;
  IF v_row.check_in_date > hotel.manila_today() THEN RAISE EXCEPTION 'too_early' USING ERRCODE = 'P0001'; END IF;
  IF v_row.room_id IS NULL THEN RAISE EXCEPTION 'room_required' USING ERRCODE = 'P0001'; END IF;
  UPDATE hotel.bookings SET status = 'checked_in', checked_in_at = now() WHERE id = v_row.id RETURNING * INTO v_row;
  RETURN v_row;
END $$;

CREATE OR REPLACE FUNCTION hotel.add_folio_charge(
  p_booking_id UUID, p_description TEXT, p_amount NUMERIC, p_charge_type TEXT
) RETURNS hotel.folio_charges LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE
  v_booking hotel.bookings := hotel.vh_load_booking(p_booking_id, ARRAY['owner', 'manager', 'frontdesk']);
  v_row hotel.folio_charges;
BEGIN
  IF v_booking.status NOT IN ('confirmed', 'checked_in') THEN RAISE EXCEPTION 'invalid_status' USING ERRCODE = 'P0001'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount > 1000000 THEN RAISE EXCEPTION 'invalid_amount' USING ERRCODE = '22023'; END IF;
  INSERT INTO hotel.folio_charges (booking_id, property_id, description, amount, charge_type, created_by)
  VALUES (v_booking.id, v_booking.property_id, btrim(p_description), round(p_amount, 2), p_charge_type, auth.uid())
  RETURNING * INTO v_row;
  RETURN v_row;
END $$;

CREATE OR REPLACE FUNCTION hotel.cancel_booking(p_booking_id UUID)
RETURNS hotel.bookings LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE v_row hotel.bookings := hotel.vh_load_booking(p_booking_id, ARRAY['owner', 'manager', 'frontdesk']);
BEGIN
  IF v_row.status NOT IN ('pending_deposit', 'confirmed') THEN RAISE EXCEPTION 'invalid_status' USING ERRCODE = 'P0001'; END IF;
  UPDATE hotel.bookings SET status = 'cancelled' WHERE id = v_row.id RETURNING * INTO v_row;
  RETURN v_row;
END $$;

-- Housekeeping board: any staff member of the property may change a room's status.
CREATE OR REPLACE FUNCTION hotel.set_room_status(p_room_id UUID, p_status TEXT)
RETURNS hotel.rooms LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE v_row hotel.rooms;
BEGIN
  SELECT * INTO v_row FROM hotel.rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'room_not_found' USING ERRCODE = 'P0002'; END IF;
  PERFORM hotel.vh_guard(v_row.property_id);
  IF p_status NOT IN ('clean', 'dirty', 'inspecting', 'maintenance') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = '22023';
  END IF;
  UPDATE hotel.rooms SET housekeeping_status = p_status WHERE id = p_room_id RETURNING * INTO v_row;
  RETURN v_row;
END $$;

-- -----------------------------------------------------------------------------
-- iCal export and storage quota (service role, called by Pages Functions)
-- -----------------------------------------------------------------------------

-- Date ranges [start_date, end_date) on which every room of the token's type is
-- taken by a confirmed or checked-in stay, from 30 days ago to a year ahead.
CREATE OR REPLACE FUNCTION hotel.ical_blocked_ranges(p_token TEXT)
RETURNS TABLE (property_name TEXT, room_type_name TEXT, room_type_id UUID, start_date DATE, end_date DATE)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE v_type hotel.room_types; v_property TEXT; v_rooms INT;
BEGIN
  IF p_token IS NULL OR char_length(p_token) < 32 THEN RETURN; END IF;
  SELECT * INTO v_type FROM hotel.room_types t WHERE t.ical_export_token = p_token;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT p.name INTO v_property FROM hotel.properties p WHERE p.id = v_type.property_id;
  SELECT count(*) INTO v_rooms FROM hotel.rooms r WHERE r.room_type_id = v_type.id;
  IF v_rooms = 0 THEN RETURN; END IF;
  RETURN QUERY
  WITH days AS (
    SELECT d::date AS day
      FROM generate_series(hotel.manila_today() - 30, hotel.manila_today() + 365, interval '1 day') AS d
  ), full_days AS (
    SELECT days.day FROM days
     WHERE (SELECT count(DISTINCT b.room_id) FROM hotel.bookings b
             JOIN hotel.rooms r ON r.id = b.room_id AND r.room_type_id = v_type.id
            WHERE b.status IN ('confirmed', 'checked_in')
              AND days.day >= b.check_in_date AND days.day < b.check_out_date) >= v_rooms
  ), islands AS (
    SELECT day, day - (row_number() OVER (ORDER BY day))::int AS grp FROM full_days
  )
  SELECT v_property, v_type.name, v_type.id, min(day), max(day) + 1 FROM islands GROUP BY grp ORDER BY min(day);
END $$;

-- -----------------------------------------------------------------------------
-- Privileges
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION hotel.is_property_member(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION hotel.property_role(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION hotel.vh_guard(UUID, TEXT[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION hotel.vh_load_booking(UUID, TEXT[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION hotel.quote_room_stay(UUID, DATE, DATE, INT, INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION hotel.check_room_availability(UUID, DATE, DATE, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION hotel.room_has_hold(UUID, DATE, DATE, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION hotel.pick_free_room(UUID, DATE, DATE, BOOLEAN, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION hotel.search_availability(UUID, DATE, DATE, INT, INT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION hotel.new_booking_code() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION hotel.create_direct_booking(UUID, UUID, DATE, DATE, INT, INT, INT, TEXT, TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION hotel.ical_blocked_ranges(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION hotel.create_frontdesk_booking(UUID, DATE, DATE, INT, INT, TEXT, TEXT, TEXT, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION hotel.verify_deposit(UUID, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION hotel.check_in_booking(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION hotel.add_folio_charge(UUID, TEXT, NUMERIC, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION hotel.cancel_booking(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION hotel.set_room_status(UUID, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION hotel.is_property_member(UUID), hotel.property_role(UUID),
  hotel.quote_room_stay(UUID, DATE, DATE, INT, INT), hotel.check_room_availability(UUID, DATE, DATE, UUID),
  hotel.compute_room_bill(NUMERIC, INT, INT, BOOLEAN),
  hotel.create_frontdesk_booking(UUID, DATE, DATE, INT, INT, TEXT, TEXT, TEXT, NUMERIC),
  hotel.verify_deposit(UUID, NUMERIC), hotel.check_in_booking(UUID),
  hotel.add_folio_charge(UUID, TEXT, NUMERIC, TEXT),
  hotel.cancel_booking(UUID), hotel.set_room_status(UUID, TEXT)
  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION hotel.search_availability(UUID, DATE, DATE, INT, INT),
  hotel.create_direct_booking(UUID, UUID, DATE, DATE, INT, INT, INT, TEXT, TEXT, TEXT, TEXT, TEXT),
  hotel.ical_blocked_ranges(TEXT)
  TO service_role;

-- -----------------------------------------------------------------------------
-- Row Level Security: staff read their own property; writes go through RPCs,
-- except owners/managers maintaining their room setup.
-- -----------------------------------------------------------------------------
ALTER TABLE hotel.properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE hotel.property_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE hotel.room_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE hotel.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE hotel.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE hotel.folio_charges ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS properties_member_select ON hotel.properties;
CREATE POLICY properties_member_select ON hotel.properties FOR SELECT TO authenticated
  USING (hotel.is_property_member(id));
DROP POLICY IF EXISTS properties_owner_update ON hotel.properties;
CREATE POLICY properties_owner_update ON hotel.properties FOR UPDATE TO authenticated
  USING (hotel.property_role(id) = 'owner') WITH CHECK (hotel.property_role(id) = 'owner');

DROP POLICY IF EXISTS property_members_select ON hotel.property_members;
CREATE POLICY property_members_select ON hotel.property_members FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR hotel.is_property_member(property_id));

DROP POLICY IF EXISTS room_types_member_select ON hotel.room_types;
CREATE POLICY room_types_member_select ON hotel.room_types FOR SELECT TO authenticated
  USING (hotel.is_property_member(property_id));
DROP POLICY IF EXISTS room_types_manager_write ON hotel.room_types;
CREATE POLICY room_types_manager_write ON hotel.room_types FOR ALL TO authenticated
  USING (hotel.property_role(property_id) IN ('owner', 'manager'))
  WITH CHECK (hotel.property_role(property_id) IN ('owner', 'manager'));

DROP POLICY IF EXISTS rooms_member_select ON hotel.rooms;
CREATE POLICY rooms_member_select ON hotel.rooms FOR SELECT TO authenticated
  USING (hotel.is_property_member(property_id));
DROP POLICY IF EXISTS rooms_manager_write ON hotel.rooms;
CREATE POLICY rooms_manager_write ON hotel.rooms FOR ALL TO authenticated
  USING (hotel.property_role(property_id) IN ('owner', 'manager'))
  WITH CHECK (hotel.property_role(property_id) IN ('owner', 'manager'));

DROP POLICY IF EXISTS bookings_member_select ON hotel.bookings;
CREATE POLICY bookings_member_select ON hotel.bookings FOR SELECT TO authenticated
  USING (hotel.is_property_member(property_id));

DROP POLICY IF EXISTS folio_member_select ON hotel.folio_charges;
CREATE POLICY folio_member_select ON hotel.folio_charges FOR SELECT TO authenticated
  USING (hotel.is_property_member(property_id));

-- -----------------------------------------------------------------------------
-- Realtime: front desk tape chart and housekeeping board update live.
-- -----------------------------------------------------------------------------
DO $$
DECLARE t TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY ARRAY['rooms', 'bookings'] LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_publication_tables
                     WHERE pubname = 'supabase_realtime' AND schemaname = 'hotel' AND tablename = t) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE hotel.%I', t);
      END IF;
    END LOOP;
  END IF;
END $$;
