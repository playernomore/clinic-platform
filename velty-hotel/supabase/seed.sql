-- Demo property for local development: localhost:8788/demo-resort. Fictional. Idempotent.
-- The demo tenant lives in VELTY Admin's core schema (Package B: iCal sync on).
INSERT INTO core.tenants (id, name) VALUES ('00000000-0000-4000-8000-00000000c001', 'Casa Alon Hospitality (demo)')
ON CONFLICT (id) DO NOTHING;
INSERT INTO core.subscriptions (tenant_id, app_slug, tier, billing_cycle, status)
VALUES ('00000000-0000-4000-8000-00000000c001', 'hotel', 'B', 'monthly', 'active')
ON CONFLICT (tenant_id, app_slug) DO NOTHING;

INSERT INTO hotel.properties (id, tenant_id, slug, name, property_type, address, payment_instructions)
VALUES ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000c001', 'demo-resort', 'Casa Alon Beach Resort', 'resort',
        'Sitio Demo, San Juan, La Union',
        'Send the deposit by GCash, Maya or any QR Ph app to the number shown at the front desk, then upload the screenshot.')
ON CONFLICT (id) DO NOTHING;

INSERT INTO hotel.room_types (id, property_id, name, base_capacity, max_capacity, weekday_rate, weekend_rate, extra_pax_rate, ical_export_token)
VALUES
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000001', 'Deluxe Sea View', 2, 4, 4500, 5500, 800,
   'demo0000000000000000000000000000000000000000deluxe'),
  ('00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-000000000001', 'Family Villa', 4, 8, 9000, 11000, 700,
   'demo00000000000000000000000000000000000000000villa')
ON CONFLICT (id) DO NOTHING;

INSERT INTO hotel.rooms (id, property_id, room_type_id, room_number)
VALUES
  ('00000000-0000-4000-8000-000000000201', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', '101'),
  ('00000000-0000-4000-8000-000000000202', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', '102'),
  ('00000000-0000-4000-8000-000000000203', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', '103'),
  ('00000000-0000-4000-8000-000000000204', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000102', 'Villa A'),
  ('00000000-0000-4000-8000-000000000205', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000102', 'Villa B')
ON CONFLICT (id) DO NOTHING;
