-- Tests for hotel_001_init.sql. Run with tests/run-local.sh.
\set ON_ERROR_STOP 1
SET search_path = hotel, pg_temp, extensions;

-- Staff fixtures
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-00000000a001', 'desk@example.test'),
  ('00000000-0000-4000-8000-00000000a002', 'outsider@example.test')
ON CONFLICT DO NOTHING;
INSERT INTO hotel.property_members (property_id, user_id, role)
VALUES ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000a001', 'frontdesk')
ON CONFLICT DO NOTHING;

DO $$
DECLARE
  c RECORD;
  v_today DATE := hotel.manila_today();
  v_fri DATE := v_today + ((5 - extract(isodow FROM v_today)::int + 7) % 7) + 7; -- a Friday 1-2 weeks out
  b1 hotel.bookings; b2 hotel.bookings; w hotel.bookings;
  v_ok BOOLEAN;
  v_n INT;
BEGIN
  -- 1. SC/PWD math: P5,000, 4 guests, 1 senior, VAT-registered.
  SELECT * INTO c FROM hotel.compute_room_bill(5000, 4, 1, TRUE);
  ASSERT c.vat_exempt_deduction = 133.93, format('vat exempt %s', c.vat_exempt_deduction);
  ASSERT c.sc_pwd_discount = 223.21, format('discount %s', c.sc_pwd_discount);
  ASSERT c.net_total = 4642.86, format('net %s', c.net_total);
  -- Non-VAT property: only the 20% on the share.
  SELECT * INTO c FROM hotel.compute_room_bill(5000, 4, 1, FALSE);
  ASSERT c.vat_exempt_deduction = 0 AND c.sc_pwd_discount = 250 AND c.net_total = 4750;
  -- Everyone a senior: whole room VAT-exempt, then 20%.
  SELECT * INTO c FROM hotel.compute_room_bill(3360, 2, 2, TRUE);
  ASSERT c.vat_exempt_deduction = 360 AND c.sc_pwd_discount = 600 AND c.net_total = 2400;

  -- 2. Weekday/weekend quote: Thu, Fri, Sat nights for 3 guests in Deluxe (base 2, +800/pax).
  ASSERT hotel.quote_room_stay('00000000-0000-4000-8000-000000000101', v_fri - 1, v_fri + 2, 2, 1)
         = 4500 + 5500 + 5500 + 3 * 800, 'quote';

  -- 3. Atomic availability: confirm two overlapping stays on room 101.
  PERFORM set_config('request.jwt.claim.sub', '', true);
  b1 := hotel.create_direct_booking('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101',
        v_fri, v_fri + 2, 2, 0, 0, 'Juan Dela Cruz', 'juan@example.test', '0917', NULL,
        'properties/00000000-0000-4000-8000-000000000001/deposits/a.jpg');
  ASSERT b1.status = 'pending_deposit' AND b1.booking_code LIKE 'VH-%' AND b1.gross_room_total = 11000;
  -- The hold pushes the next web booking to another room.
  b2 := hotel.create_direct_booking('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101',
        v_fri + 1, v_fri + 3, 2, 0, 0, 'Maria Clara', NULL, NULL, NULL,
        'properties/00000000-0000-4000-8000-000000000001/deposits/b.jpg');
  ASSERT b2.room_id <> b1.room_id, 'hold respected';

  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a001', true);
  b1 := hotel.verify_deposit(b1.id, 5500);
  ASSERT b1.status = 'confirmed';
  ASSERT NOT hotel.check_room_availability(b1.room_id, v_fri + 1, v_fri + 4), 'overlap detected';
  ASSERT hotel.check_room_availability(b1.room_id, v_fri + 2, v_fri + 4), 'checkout day is free';

  -- Force b2 onto b1's room, then verify: it must move to a free room, not overlap.
  UPDATE hotel.bookings SET room_id = b1.room_id WHERE id = b2.id;
  b2 := hotel.verify_deposit(b2.id, 1000);
  ASSERT b2.status = 'confirmed' AND b2.room_id <> b1.room_id, 'reassigned';

  -- Walk-in on the same room and dates is refused by the RPC...
  BEGIN
    PERFORM hotel.create_frontdesk_booking(b1.room_id, v_fri, v_fri + 1, 2, 0, 'Walk In', NULL);
    RAISE EXCEPTION 'expected room_unavailable';
  EXCEPTION WHEN raise_exception THEN
    ASSERT SQLERRM = 'room_unavailable', SQLERRM;
  END;
  -- ...and by the exclusion constraint for any direct write.
  BEGIN
    INSERT INTO hotel.bookings (property_id, room_id, room_type_id, check_in_date, check_out_date, status)
    VALUES (b1.property_id, b1.room_id, b1.room_type_id, v_fri + 1, v_fri + 2, 'confirmed');
    RAISE EXCEPTION 'expected exclusion violation';
  EXCEPTION WHEN exclusion_violation THEN NULL;
  END;

  -- 4. SC/PWD discount needs one ID per senior; then folio, check-in and check-out.
  BEGIN
    PERFORM hotel.apply_sc_pwd_discount(b1.id, 1, '[]'::jsonb);
    RAISE EXCEPTION 'expected ids_required';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    PERFORM hotel.apply_sc_pwd_discount(b1.id, 1, '["OSCA-12345"]'::jsonb);
    RAISE EXCEPTION 'expected ids_required (bare ID numbers are not enough)';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  b1 := hotel.apply_sc_pwd_discount(b1.id, 1,
          '[{"full_name": "Lola Basyang", "id_type": "OSCA", "id_number": "osca-12345"}]'::jsonb);
  ASSERT (SELECT count(*) FROM hotel.booking_sc_pwd WHERE booking_id = b1.id AND full_name = 'Lola Basyang'
            AND id_type = 'OSCA' AND id_number = 'OSCA-12345') = 1, 'sc/pwd entry stored';
  ASSERT b1.vat_exempt_deduction = 589.29 AND b1.sc_pwd_discount = 982.14 AND b1.net_total = 9428.57,
         format('%s %s %s', b1.vat_exempt_deduction, b1.sc_pwd_discount, b1.net_total);

  w := hotel.create_frontdesk_booking('00000000-0000-4000-8000-000000000204', v_today, v_today + 1, 2, 0, 'Pedro Penduko', NULL);
  PERFORM hotel.add_folio_charge(w.id, 'Minibar', 250, 'minibar');
  w := hotel.check_in_booking(w.id);
  ASSERT w.status = 'checked_in';
  -- Check-out needs the Manual BIR Sales Invoice ref and a zero balance.
  BEGIN
    PERFORM hotel.check_out_booking(w.id, 9250);
    RAISE EXCEPTION 'expected bir_invoice_ref_required';
  EXCEPTION WHEN invalid_parameter_value THEN ASSERT SQLERRM = 'bir_invoice_ref_required', SQLERRM;
  END;
  BEGIN
    PERFORM hotel.check_out_booking(w.id, hotel.folio_balance(w.id) - 1, 'cash', NULL, 'SI-0001');
    RAISE EXCEPTION 'expected balance_due';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM = 'balance_due', SQLERRM;
  END;
  ASSERT (SELECT amount_paid FROM hotel.bookings WHERE id = w.id) = 0, 'failed check-out rolled back the payment';
  ASSERT hotel.folio_balance(w.id) = w.net_total + 250, 'balance = room + minibar';
  w := hotel.check_out_booking(w.id, hotel.folio_balance(w.id), 'gcash', 'GC-778', 'si-0001');
  ASSERT w.status = 'checked_out' AND w.amount_paid = w.net_total + 250;
  ASSERT (SELECT status = 'settled' AND bir_invoice_ref = 'SI-0001' FROM hotel.folios WHERE booking_id = w.id), 'folio settled';
  ASSERT (SELECT method FROM hotel.folio_payments WHERE booking_id = w.id) = 'gcash';
  ASSERT (hotel.folio_summary(w.id) #>> '{folio,bir_invoice_ref}') = 'SI-0001';
  ASSERT (SELECT housekeeping_status FROM hotel.rooms WHERE id = w.room_id) = 'dirty', 'room dirty after checkout';
  PERFORM hotel.set_room_status(w.room_id, 'clean');

  -- 5. Outsiders are refused.
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a002', true);
  BEGIN
    PERFORM hotel.check_in_booking(b1.id);
    RAISE EXCEPTION 'expected forbidden';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- 6. iCal: Deluxe has 3 rooms; fully blocked only when all 3 are taken.
  SELECT count(*) INTO v_n FROM hotel.ical_blocked_ranges('demo0000000000000000000000000000000000000000deluxe');
  ASSERT v_n = 0, 'not fully booked yet';
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a001', true);
  PERFORM hotel.create_frontdesk_booking(r.id, v_fri, v_fri + 1, 2, 0, 'Filler Guest', NULL)
     FROM hotel.rooms r
    WHERE r.room_type_id = '00000000-0000-4000-8000-000000000101'
      AND hotel.check_room_availability(r.id, v_fri, v_fri + 1);
  SELECT count(*) INTO v_n FROM hotel.ical_blocked_ranges('demo0000000000000000000000000000000000000000deluxe')
   WHERE start_date = v_fri AND end_date = v_fri + 1;
  ASSERT v_n = 1, 'fully booked night exported';

  -- 7. Storage quota (Package B: 50 GB per tenant).
  ASSERT hotel.reserve_storage('00000000-0000-4000-8000-000000000001', 1000);
  ASSERT NOT hotel.reserve_storage('00000000-0000-4000-8000-000000000001', 53687091200);
  ASSERT hotel.reserve_storage('00000000-0000-4000-8000-000000000001', 16106127360), '15 GB fits on B';
  ASSERT hotel.reserve_storage('00000000-0000-4000-8000-000000000001', -16106127360);
  ASSERT hotel.reserve_storage('00000000-0000-4000-8000-000000000001', -1000);
  RAISE NOTICE 'hotel_001_init tests: ok';
END $$;

-- 8. RLS: an outsider sees nothing; a member sees their property.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a002', false);
DO $$ BEGIN ASSERT (SELECT count(*) FROM hotel.bookings) = 0, 'outsider sees bookings'; END $$;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a001', false);
DO $$ BEGIN ASSERT (SELECT count(*) FROM hotel.rooms) = 5, 'member sees rooms'; END $$;
RESET ROLE;

-- 9. Realtime publication covers rooms and bookings.
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM pg_publication_tables WHERE pubname = 'supabase_realtime'
          AND tablename IN ('rooms', 'bookings')) = 2;
END $$;
