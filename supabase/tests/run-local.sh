#!/usr/bin/env bash
# Applies all migrations + seed (twice, to prove it is idempotent) to a fresh
# local database, then runs the SQL tests. Usage:
#   PSQL="sudo -u postgres psql" supabase/tests/run-local.sh
set -euo pipefail
DIR="$(cd "$(dirname "$0")/.." && pwd)"
PSQL="${PSQL:-psql}"
DB="${DB:-clinic_platform_test}"
P="$PSQL -v ON_ERROR_STOP=1 -q -X"

$P -c "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB"
$P -d "$DB" -f "$DIR/tests/local-stubs.sql"
for f in "$DIR"/migrations/*.sql; do $P -d "$DB" -f "$f"; done
# Supabase grants table access to the authenticated role by default.
$P -d "$DB" -c "GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated; GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO authenticated;"
$P -d "$DB" -f "$DIR/seed.sql"
$P -d "$DB" -f "$DIR/seed.sql"
$P -d "$DB" -f "$DIR/tests/003_queue_and_records.test.sql"
$P -d "$DB" -f "$DIR/tests/004_consult_audit_drive.test.sql"
$P -d "$DB" -f "$DIR/tests/005_admin_settings.test.sql"
$P -d "$DB" -f "$DIR/tests/006_booking_notifications.test.sql"
$P -d "$DB" -f "$DIR/tests/007_reminders.test.sql"
$P -d "$DB" -f "$DIR/tests/008_reports_addon.test.sql"
$P -d "$DB" -f "$DIR/tests/009_billing_log.test.sql"
$P -d "$DB" -f "$DIR/tests/010_booking_limits.test.sql"
$P -d "$DB" -f "$DIR/tests/011_sales_leads.test.sql"
$P -d "$DB" -f "$DIR/tests/012_booking_manage.test.sql"
$P -d "$DB" -f "$DIR/tests/013_gallery_storage.test.sql"
$P -d "$DB" -f "$DIR/tests/014_care_services.test.sql"
$P -d "$DB" -f "$DIR/tests/015_clinical_documents.test.sql"
$P -d "$DB" -f "$DIR/tests/016_patient_portal.test.sql"
$P -d "$DB" -f "$DIR/tests/017_self_checkin.test.sql"
$P -d "$DB" -f "$DIR/tests/018_dispensary.test.sql"
$P -d "$DB" -f "$DIR/tests/019_sms_credits.test.sql"
$P -d "$DB" -f "$DIR/tests/020_dfy_fulfillment.test.sql"
$P -d "$DB" -f "$DIR/tests/021_free_trial.test.sql"
$P -d "$DB" -f "$DIR/tests/022_trial_grace.test.sql"
$P -d "$DB" -f "$DIR/tests/027_staff_chat.test.sql"
$P -d "$DB" -f "$DIR/tests/029_rls_tighten.test.sql"
$P -d "$DB" -f "$DIR/tests/030_subscription_proofs.test.sql"
$P -d "$DB" -f "$DIR/tests/032_addon_cart.test.sql"
$P -d "$DB" -f "$DIR/tests/033_staff_profiles.test.sql"
$P -d "$DB" -f "$DIR/tests/034_addon_card_checkout.test.sql"
$P -d "$DB" -f "$DIR/tests/035_online_payments.test.sql"
