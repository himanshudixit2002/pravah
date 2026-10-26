#!/usr/bin/env bash
# Runs a module's pgTAP tests in an ephemeral database on the local Supabase Postgres container.
#
#   scripts/db-test.sh <module>   applies foundation + committed migrations up to the module's own, runs supabase/tests/<module>.sql
#   scripts/db-test.sh all        applies every migration and runs every test file
#   DB_TEST_WITH=a,b scripts/db-test.sh <module>   also applies the uncommitted migrations of modules a and b
#
# The script never touches the main `postgres` database, so many agents can run it concurrently.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
MODULE="${1:?usage: scripts/db-test.sh <module>|all}"
CONTAINER="${DB_CONTAINER:-$(docker ps --format '{{.Names}}' | grep -E '^supabase_db_' | head -1)}"
if [[ -z "$CONTAINER" ]]; then
  echo "No supabase_db_* container is running. Start it with: pnpm db:start" >&2
  exit 2
fi
DB="pravah_test_$(echo "$MODULE" | tr -c 'a-z0-9' '_')_$$"
PSQL=(docker exec -i -e PGOPTIONS="-c client_min_messages=warning" "$CONTAINER" psql -U postgres -v ON_ERROR_STOP=1 -q)

cleanup() { docker exec -i "$CONTAINER" psql -U postgres -q -c "drop database if exists $DB with (force)" >/dev/null 2>&1 || true; }
trap cleanup EXIT

"${PSQL[@]}" -c "create database $DB" >/dev/null

apply() { echo "  applying $1"; "${PSQL[@]}" -d "$DB" -o /dev/null < "$1"; }

apply supabase/test-harness/auth-stub.sql

if [[ "$MODULE" == "all" ]]; then
  for f in $(ls supabase/migrations/*.sql | sort); do apply "$f"; done
  apply supabase/seed/test-helpers.sql
  TESTS=$(ls supabase/tests/*.sql | sort)
else
  OWN=$(ls supabase/migrations/*_"$MODULE".sql 2>/dev/null | sort || true)
  if [[ -z "$OWN" ]]; then echo "No migration named *_$MODULE.sql" >&2; exit 2; fi
  LAST=$(echo "$OWN" | tail -1 | xargs basename)
  # committed migrations (other modules) + this module's own working-tree files, in numeric order
  # Uncommitted migrations of finished dependencies can be included explicitly:
  #   DB_TEST_WITH=inventory,sales scripts/db-test.sh payments
  WITH=""
  for dep in $(echo "${DB_TEST_WITH:-}" | tr ',' ' '); do
    WITH="$WITH $(ls supabase/migrations/*_"$dep".sql 2>/dev/null || true)"
  done
  FILES=$( (git ls-files supabase/migrations/*.sql; echo "$OWN"; for w in $WITH; do echo "$w"; done) | sed 's#^supabase/migrations/##' | sed '/^$/d' | sort -u | awk -v last="$LAST" '$0 <= last')
  for f in $FILES; do apply "supabase/migrations/$f"; done
  apply supabase/seed/test-helpers.sql
  TESTS="supabase/tests/$MODULE.sql"
  if [[ ! -f "$TESTS" ]]; then echo "Missing supabase/tests/$MODULE.sql" >&2; exit 2; fi
fi

STATUS=0
for t in $TESTS; do
  echo "== $t"
  OUT=$(docker exec -i -e PGOPTIONS="-c client_min_messages=warning" "$CONTAINER" psql -U postgres -d "$DB" -v ON_ERROR_STOP=1 -q -At < "$t" 2>&1) || STATUS=1
  echo "$OUT" | grep -E '^(ok|not ok|#|Bail|ERROR|LINE|DETAIL|HINT|psql:|[0-9]+\.\.[0-9]+)' || echo "$OUT"
  if echo "$OUT" | grep -qE '^not ok|ERROR|Bail out'; then STATUS=1; fi
  # finish() reports a stale plan(n) or failures only as diagnostics, so treat them as failures too.
  if echo "$OUT" | grep -qE '^# Looks like you (planned|failed|died)'; then STATUS=1; fi
  if ! echo "$OUT" | grep -qE '^[0-9]+\.\.[0-9]+$'; then echo "no pgTAP plan line in $t"; STATUS=1; fi
done
if [[ $STATUS -eq 0 ]]; then echo "db-test: PASS ($MODULE)"; else echo "db-test: FAIL ($MODULE)"; fi
exit $STATUS
