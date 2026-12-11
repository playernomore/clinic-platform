#!/usr/bin/env bash
# Applies the migration twice (to prove it is idempotent) to a fresh local
# Postgres 16 database, then runs the SQL tests. Usage:
#   PSQL="sudo -u postgres psql" supabase/tests/run-local.sh
set -euo pipefail
DIR="$(cd "$(dirname "$0")/.." && pwd)"
PSQL="${PSQL:-psql}"
DB="${DB:-hotel_test}"
P="$PSQL -v ON_ERROR_STOP=1 -q -X"

$P -c "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB"
$P -d "$DB" -f "$DIR/tests/local-stubs.sql"
# The VELTY Admin core contract (stand-ins only where core is missing).
for pass in 1 2; do $P -d "$DB" -f "$DIR/core/core_contract.sql"; done
# Migrations apply in file-name order; each pass runs them all again.
for pass in 1 2; do
  for f in "$DIR"/migrations/*.sql; do $P -d "$DB" -f "$f"; done
done
# Supabase grants table access to these roles by default; RLS does the rest.
$P -d "$DB" -c "GRANT ALL ON ALL TABLES IN SCHEMA hotel TO authenticated, service_role;"
$P -d "$DB" -f "$DIR/seed.sql"
$P -d "$DB" -f "$DIR/seed.sql"
for t in "$DIR"/tests/*.test.sql; do $P -d "$DB" -f "$t"; done
echo "All SQL tests passed."
