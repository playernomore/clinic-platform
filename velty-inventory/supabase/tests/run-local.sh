#!/usr/bin/env bash
# Applies the migration twice (to prove it is idempotent) to a fresh local
# database, then runs the SQL tests. Usage:
#   PSQL="sudo -u postgres psql" supabase/tests/run-local.sh
set -euo pipefail
DIR="$(cd "$(dirname "$0")/.." && pwd)"
PSQL="${PSQL:-psql}"
DB="${DB:-velty_inventory_test}"
P="$PSQL -v ON_ERROR_STOP=1 -q -X"

$P -c "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB"
$P -d "$DB" -f "$DIR/tests/local-stubs.sql"
$P -d "$DB" -f "$DIR/migrations/velty_inventory_init.sql"
$P -d "$DB" -f "$DIR/migrations/velty_inventory_init.sql"
$P -d "$DB" -f "$DIR/tests/velty_inventory.test.sql"
echo "All VELTY Inventory SQL tests passed."
