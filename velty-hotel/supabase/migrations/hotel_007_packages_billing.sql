-- =============================================================================
-- VELTY Hotel Phase 1: package limits and payment proofs (VELTY Admin core).
-- Runs after hotel_006_tenancy_folio.sql (file names sort in apply order).
--
-- Limits come from hotel.entitlements() (hotel_001_init.sql), which reads
-- core.tenant_subscription() + core.plan_limits(). Enforced here, in the
-- database, whoever writes:
--   * rooms           8 / 25 / 75 per tenant (+10 per Extra Rooms add-on)  [hotel_003]
--   * desk seats      active manager + frontdesk staff: 2 on Package A,
--                     unlimited on B / C (owner and housekeeping are free)
--   * properties      1 on A / B, 2 on C
--   * storage         15 / 50 / 150 GB per tenant, across its properties
-- Payment proofs: the owner uploads a QR Ph / GCash / bank screenshot; the
-- Pages Function stores it in R2 under tenants/<tenant>/billing/ and calls
-- submit_payment_proof(), which hands it to core.submit_payment_proof().
-- VELTY Admin verifies it and moves paid_until. The hotel app never marks
-- itself paid.
--
-- Idempotent: safe to run twice.
-- =============================================================================

-- Desk seats per tenant.
CREATE OR REPLACE FUNCTION hotel.enforce_desk_seats()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE v_max INT; v_count INT;
BEGIN
  IF NOT NEW.is_active OR NEW.role NOT IN ('manager', 'frontdesk') THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.is_active AND OLD.role IN ('manager', 'frontdesk') THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('velty_seats:' || NEW.tenant_id::text, 0));
  v_max := (hotel.entitlements(NEW.tenant_id) ->> 'max_desk_seats')::int;
  IF v_max IS NULL THEN RETURN NEW; END IF;
  SELECT count(*) INTO v_count FROM hotel.property_members
   WHERE tenant_id = NEW.tenant_id AND is_active AND role IN ('manager', 'frontdesk')
     AND NOT (property_id = NEW.property_id AND user_id = NEW.user_id);
  IF v_count >= v_max THEN
    RAISE EXCEPTION 'seat_limit_reached' USING ERRCODE = 'P0001', DETAIL = format('max_desk_seats = %s', v_max);
  END IF;
  RETURN NEW;
END $$;
-- Runs after trg_property_members_tenant (trigger names fire in order) so tenant_id is set.
DROP TRIGGER IF EXISTS trg_property_members_zseats ON hotel.property_members;
CREATE TRIGGER trg_property_members_zseats BEFORE INSERT OR UPDATE OF role, is_active ON hotel.property_members
  FOR EACH ROW EXECUTE FUNCTION hotel.enforce_desk_seats();

-- Properties per tenant.
CREATE OR REPLACE FUNCTION hotel.enforce_max_properties()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE v_max INT; v_count INT;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.tenant_id = OLD.tenant_id THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('velty_properties:' || NEW.tenant_id::text, 0));
  v_max := (hotel.entitlements(NEW.tenant_id) ->> 'max_properties')::int;
  SELECT count(*) INTO v_count FROM hotel.properties WHERE tenant_id = NEW.tenant_id AND id <> NEW.id;
  IF v_count >= v_max THEN
    RAISE EXCEPTION 'property_limit_reached' USING ERRCODE = 'P0001', DETAIL = format('max_properties = %s', v_max);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_properties_max ON hotel.properties;
CREATE TRIGGER trg_properties_max BEFORE INSERT OR UPDATE OF tenant_id ON hotel.properties
  FOR EACH ROW EXECUTE FUNCTION hotel.enforce_max_properties();

-- Reserves (or, with a negative amount, releases) storage for an upload.
-- FALSE when the upload would put the TENANT over its package's storage.
CREATE OR REPLACE FUNCTION hotel.reserve_storage(p_property_id UUID, p_bytes BIGINT)
RETURNS BOOLEAN LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE v_tenant UUID; v_used BIGINT; v_limit BIGINT;
BEGIN
  SELECT tenant_id INTO v_tenant FROM hotel.properties WHERE id = p_property_id;
  IF NOT FOUND THEN RETURN FALSE; END IF;
  IF coalesce(p_bytes, 0) > 0 THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('velty_storage:' || v_tenant::text, 0));
    v_limit := (hotel.entitlements(v_tenant) ->> 'storage_bytes')::bigint;
    SELECT coalesce(sum(storage_used_bytes), 0) INTO v_used FROM hotel.properties WHERE tenant_id = v_tenant;
    IF v_used + p_bytes > v_limit THEN RETURN FALSE; END IF;
  END IF;
  UPDATE hotel.properties SET storage_used_bytes = greatest(storage_used_bytes + coalesce(p_bytes, 0), 0)
   WHERE id = p_property_id;
  RETURN TRUE;
END $$;

-- What any staff member's screens need to show or hide (no billing detail).
CREATE OR REPLACE FUNCTION hotel.property_entitlements(p_property_id UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE v_e JSONB;
BEGIN
  IF auth.uid() IS NOT NULL THEN PERFORM hotel.vh_guard(p_property_id); END IF;
  v_e := hotel.entitlements((SELECT tenant_id FROM hotel.properties WHERE id = p_property_id));
  RETURN jsonb_build_object(
    'tier', v_e -> 'tier', 'status', v_e -> 'status', 'can_write', v_e -> 'can_write',
    'max_rooms', v_e -> 'max_rooms', 'max_desk_seats', v_e -> 'max_desk_seats',
    'ical_sync', v_e -> 'ical_sync', 'dot_reports', v_e -> 'dot_reports', 'lgu_reports', v_e -> 'lgu_reports',
    'folio_dine_sync', v_e -> 'folio_dine_sync', 'drive_backup', v_e -> 'drive_backup');
END $$;

-- Owner's Billing tab: package, usage against limits, recent payment proofs.
CREATE OR REPLACE FUNCTION hotel.my_billing(p_property_id UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE v_tenant UUID;
BEGIN
  PERFORM hotel.vh_guard(p_property_id, ARRAY['owner']);
  SELECT tenant_id INTO v_tenant FROM hotel.properties WHERE id = p_property_id;
  RETURN jsonb_build_object(
    'entitlements', hotel.entitlements(v_tenant),
    'usage', jsonb_build_object(
      'rooms', (SELECT count(*) FROM hotel.rooms WHERE tenant_id = v_tenant),
      'desk_seats', (SELECT count(*) FROM hotel.property_members
                      WHERE tenant_id = v_tenant AND is_active AND role IN ('manager', 'frontdesk')),
      'properties', (SELECT count(*) FROM hotel.properties WHERE tenant_id = v_tenant),
      'storage_bytes', (SELECT coalesce(sum(storage_used_bytes), 0) FROM hotel.properties WHERE tenant_id = v_tenant)),
    'proofs', coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM core.list_payment_proofs(v_tenant, 'hotel') x), '[]'::jsonb)
  );
END $$;

-- Service role only (the Pages Function has stored the proof in R2 and
-- checked the user's token). The user must be an owner of the property.
CREATE OR REPLACE FUNCTION hotel.submit_payment_proof(
  p_property_id UUID, p_user_id UUID, p_tier TEXT, p_billing_cycle TEXT, p_amount_php NUMERIC,
  p_method TEXT, p_reference TEXT, p_r2_bucket TEXT, p_r2_key TEXT
) RETURNS UUID LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE v_tenant UUID;
BEGIN
  SELECT p.tenant_id INTO v_tenant FROM hotel.properties p
    JOIN hotel.property_members m ON m.property_id = p.id
   WHERE p.id = p_property_id AND m.user_id = p_user_id AND m.is_active AND m.role = 'owner';
  IF NOT FOUND THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF p_tier NOT IN ('A', 'B', 'C') OR p_billing_cycle NOT IN ('monthly', 'annual') THEN
    RAISE EXCEPTION 'invalid_plan' USING ERRCODE = '22023';
  END IF;
  IF p_amount_php IS NULL OR p_amount_php <= 0 OR p_amount_php > 1000000 THEN
    RAISE EXCEPTION 'invalid_amount' USING ERRCODE = '22023';
  END IF;
  IF p_method NOT IN ('gcash', 'qr_ph', 'maya', 'bank') THEN RAISE EXCEPTION 'invalid_method' USING ERRCODE = '22023'; END IF;
  IF p_r2_key IS NULL OR p_r2_key NOT LIKE 'tenants/' || v_tenant::text || '/billing/%' THEN
    RAISE EXCEPTION 'invalid_key' USING ERRCODE = '22023';
  END IF;
  RETURN core.submit_payment_proof(v_tenant, 'hotel', p_tier, p_billing_cycle, p_amount_php, p_method,
                                   left(p_reference, 80), p_r2_bucket, p_r2_key, p_user_id);
END $$;

REVOKE ALL ON FUNCTION hotel.enforce_desk_seats() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION hotel.enforce_max_properties() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION hotel.reserve_storage(UUID, BIGINT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION hotel.property_entitlements(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION hotel.my_billing(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION hotel.submit_payment_proof(UUID, UUID, TEXT, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION hotel.reserve_storage(UUID, BIGINT),
  hotel.submit_payment_proof(UUID, UUID, TEXT, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION hotel.property_entitlements(UUID), hotel.my_billing(UUID) TO authenticated, service_role;
