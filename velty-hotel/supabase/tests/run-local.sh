#!/usr/bin/env bash
# Applies the migration twice (to prove it is idempotent) to a fresh local
# Postgres 16 database, then runs the SQL tests. Usage:
#   PSQL="sudo -u postgres psql" supabase/tests/run-local.sh
set -euo pipefail
DIR="$(cd "$(dirname "$0")/.." && pwd)"
PSQL="${PSQL:-psql}"
DB="${DB:-velty_hotel_test}"
P="$PSQL -v ON_ERROR_STOP=1 -q -X"

$P -c "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB"
$P -d "$DB" -f "$DIR/tests/local-stubs.sql"
$P -d "$DB" -f "$DIR/migrations/velty_hotel_init.sql"
$P -d "$DB" -f "$DIR/migrations/velty_hotel_init.sql"
# Supabase grants table access to these roles by default; RLS does the rest.
$P -d "$DB" -c "GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated, service_role;"
$P -d "$DB" -f "$DIR/seed.sql"
$P -d "$DB" -f "$DIR/seed.sql"
$P -d "$DB" -f "$DIR/tests/velty_hotel_init.test.sql"
echo "All SQL tests passed."
