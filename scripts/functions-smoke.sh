#!/usr/bin/env bash
# Smoke test of the Edge Functions against the running local Supabase stack:
#
#   bash scripts/functions-smoke.sh
#
#  1. bundles the functions (supabase/functions/_build/bundle.ts);
#  2. builds a throwaway database on the running Postgres container (foundation migration only) to
#     hold the worker's queue, so the test never writes to the main `postgres` database: the worker
#     reaches it through WORKER_DB_URL, while module handlers read the main database through PostgREST;
#  3. serves the functions in the background with `supabase functions serve --no-verify-jwt` and the
#     settings of supabase/functions/.env.example;
#  4. checks event-worker (refuses a missing secret; delivers an event, retries a failing handler with
#     backoff and parks an invalid payload in one run; parks the failing event on its tenth delivery)
#     and scheduled (runs push_receipts; asks for a job; refuses unknown jobs and wrong secrets);
#  5. stops serving, drops the throwaway database and, if the edge runtime container was running
#     before, starts it again the way `supabase start` serves it: `functions serve` removes that
#     container when it stops, and `supabase start` does not recreate it while the stack runs.
#
# The output of a run is recorded in docs/runbooks/edge-functions.md.
set -euo pipefail
set -m # background jobs get their own process group, so serve stops as a whole

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

FUNCTIONS_URL="${FUNCTIONS_URL:-http://127.0.0.1:54321/functions/v1}"
DB_CONTAINER="${DB_CONTAINER:-$(docker ps --format '{{.Names}}' | grep -E '^supabase_db_' | head -1 || true)}"
if [[ -z "$DB_CONTAINER" ]]; then
  echo "No supabase_db_* container is running. Start the stack with: pnpm db:start" >&2
  exit 2
fi
RUNTIME_CONTAINER="supabase_edge_runtime_${DB_CONTAINER#supabase_db_}"
DB="pravah_fn_smoke_$$"
SECRET="$(sed -n 's/^JOB_SECRET=//p' supabase/functions/.env.example)"
WORK="$(mktemp -d)"
SERVE_PID=""
PASSED=0

if pgrep -f "supabase functions serve" >/dev/null; then
  echo "Another 'supabase functions serve' is running and owns $RUNTIME_CONTAINER; stop it first." >&2
  exit 2
fi
RUNTIME_WAS_RUNNING=no
if docker ps --format '{{.Names}}' | grep -qx "$RUNTIME_CONTAINER"; then RUNTIME_WAS_RUNNING=yes; fi

sql() {
  docker exec -i "$DB_CONTAINER" psql -U postgres -d "$DB" -v ON_ERROR_STOP=1 -qAt -c "$1"
}

wait_for_log() { # pattern, file, seconds
  local deadline=$((SECONDS + $3))
  until grep -q "$1" "$2" 2>/dev/null; do
    if ((SECONDS >= deadline)); then
      echo "Timed out waiting for '$1'. Log:" >&2
      tail -40 "$2" >&2
      return 1
    fi
    sleep 1
  done
}

start_serve() { # log file, serve flags...
  local log=$1
  shift
  pnpm exec supabase functions serve "$@" >"$log" 2>&1 &
  SERVE_PID=$!
  wait_for_log "Serving functions on" "$log" 120
}

stop_serve() { # signal
  [[ -n "$SERVE_PID" ]] || return 0
  kill "-$1" -- "-$SERVE_PID" 2>/dev/null || true
  for _ in $(seq 1 30); do
    if ! kill -0 "$SERVE_PID" 2>/dev/null; then break; fi
    sleep 1
  done
  kill -KILL -- "-$SERVE_PID" 2>/dev/null || true
  SERVE_PID=""
}

restore_runtime() {
  [[ "$RUNTIME_WAS_RUNNING" == yes ]] || return 0
  if docker ps --format '{{.Names}}' | grep -qx "$RUNTIME_CONTAINER"; then return 0; fi
  echo "== restoring $RUNTIME_CONTAINER as supabase start serves it"
  start_serve "$WORK/restore.log"
  # Detach: functions serve removes its container only when it exits cleanly.
  stop_serve KILL
  sleep 1
  if ! docker ps --format '{{.Names}}' | grep -qx "$RUNTIME_CONTAINER"; then
    echo "Could not restore $RUNTIME_CONTAINER; restart the stack (pnpm db:stop && pnpm db:start)." >&2
    return 1
  fi
}

cleanup() {
  local status=$?
  if ((status != 0)) && [[ -f "$WORK/serve.log" ]]; then
    echo "-- last lines of the functions log:" >&2
    grep -v '^\s*$' "$WORK/serve.log" | tail -25 >&2
  fi
  stop_serve INT
  docker exec -i "$DB_CONTAINER" psql -U postgres -q -c "drop database if exists $DB with (force)" \
    >/dev/null 2>&1 || true
  restore_runtime || status=1
  rm -rf "$WORK"
  if ((status == 0)); then echo "functions-smoke: PASS ($PASSED checks)"; else echo "functions-smoke: FAIL"; fi
  exit "$status"
}
trap cleanup EXIT

call() { # method, path, [job secret], [body]; sets STATUS and BODY
  local args=(-sS -m 120 -X "$1" "$FUNCTIONS_URL$2" -H 'content-type: application/json' -w $'\n%{http_code}')
  if [[ -n "${3:-}" ]]; then args+=(-H "X-Job-Secret: $3"); fi
  if [[ -n "${4:-}" ]]; then args+=(--data "$4"); fi
  local response
  response="$(curl "${args[@]}")"
  STATUS="${response##*$'\n'}"
  BODY="${response%$'\n'*}"
}

check() { # description, expected status, JavaScript expression over the parsed body `r`
  if [[ "$STATUS" != "$2" ]]; then
    echo "FAIL $1: HTTP $STATUS, expected $2: $BODY" >&2
    exit 1
  fi
  if ! node -e 'const r = JSON.parse(process.argv[1]); process.exit(new Function("r", `return (${process.argv[2]});`)(r) ? 0 : 1);' "$BODY" "$3"; then
    echo "FAIL $1: ($3) is false for $BODY" >&2
    exit 1
  fi
  PASSED=$((PASSED + 1))
  echo "ok   $1"
}

check_sql() { # description, query, expected output
  local actual
  actual="$(sql "$2")"
  if [[ "$actual" != "$3" ]]; then
    echo "FAIL $1: got '$actual', expected '$3'" >&2
    exit 1
  fi
  PASSED=$((PASSED + 1))
  echo "ok   $1"
}

echo "== bundling the functions"
pnpm exec tsx supabase/functions/_build/bundle.ts

echo "== throwaway queue database $DB"
docker exec -i "$DB_CONTAINER" psql -U postgres -q -c "create database $DB" >/dev/null
for file in supabase/test-harness/auth-stub.sql supabase/migrations/20261021000001_foundation.sql; do
  docker exec -i -e PGOPTIONS="-c client_min_messages=warning" "$DB_CONTAINER" \
    psql -U postgres -d "$DB" -v ON_ERROR_STOP=1 -q -o /dev/null <"$file"
done
check_sql "the queue database has pgmq domain_events" \
  "select count(*) from pgmq.list_queues() where queue_name = 'domain_events'" 1

# The edge runtime cannot resolve `supabase_db_*` (underscore): reach Postgres by its `db` alias.
ENV_FILE="$WORK/functions.env"
grep -v '^WORKER_DB_URL=' supabase/functions/.env.example >"$ENV_FILE"
echo "WORKER_DB_URL=postgresql://postgres:postgres@db:5432/${DB}" >>"$ENV_FILE"

echo "== serving the functions (supabase functions serve --no-verify-jwt)"
start_serve "$WORK/serve.log" --no-verify-jwt --env-file "$ENV_FILE"

echo "== event-worker"
call POST /event-worker
check "event-worker refuses a request without X-Job-Secret" 401 'r.error.code === "UNAUTHENTICATED"'

ORG="$(sql "select gen_random_uuid()")"
DELIVERED="$(sql "select app.append_event('FileUploaded', 1, '$ORG', null,
  jsonb_build_object('organizationId', '$ORG', 'fileId', gen_random_uuid(), 'ownerType', 'organization',
    'ownerId', '$ORG', 'contentType', 'image/png', 'sizeBytes', 1024, 'visibility', 'public'),
  'smoke-delivered')")"
FAILING="$(sql "select app.append_event('OrganizationVerified', 1, '$ORG', null,
  jsonb_build_object('organizationId', '$ORG', 'verifiedAt', '2026-10-26T00:00:00.000Z'),
  'smoke-failing')")"
INVALID="$(sql "select app.append_event('FileUploaded', 1, '$ORG', null, '{\"fileId\": 42}'::jsonb,
  'smoke-invalid')")"

call POST /event-worker "$SECRET"
check "one run delivers, retries and parks" 200 \
  'r.ok && r.read === 3 && r.acknowledged === 1 && r.retried === 1 && r.parked === 1 && r.stoppedBy === "queue_empty"'
check_sql "the delivered event is archived and stamped dispatched" \
  "select dispatched_at is not null and last_error is null from outbox_events where id = '$DELIVERED'" t
check_sql "the invalid payload is parked at once" \
  "select dispatched_at is null and last_error like 'parked: EVENT_PAYLOAD_INVALID%' from outbox_events where id = '$INVALID'" t
check_sql "the failing handler is named on its outbox row" \
  "select attempts || ' ' || split_part(last_error, ':', 1) from outbox_events where id = '$FAILING'" \
  "1 organizations.markVerified"
check_sql "the failing event waits out its backoff in the queue" \
  "select count(*) from pgmq.q_domain_events where message->>'id' = '$FAILING' and vt > now() + interval '10 seconds'" 1
check_sql "the acknowledged and the parked message are archived" "select count(*) from pgmq.a_domain_events" 2

call POST /event-worker "$SECRET"
check "a second run finds nothing visible yet" 200 'r.read === 0 && r.acknowledged === 0'

sql "update pgmq.q_domain_events set vt = now(), read_ct = 9 where message->>'id' = '$FAILING'" >/dev/null
call POST /event-worker "$SECRET"
check "the tenth delivery parks the still-failing event" 200 'r.read === 1 && r.parked === 1'
check_sql "the parked reason keeps the attempts and the handler error" \
  "select attempts || ' ' || (last_error like 'parked: after 10 attempts: organizations.markVerified: ORG_NOT_FOUND%') from outbox_events where id = '$FAILING'" \
  "10 true"
check_sql "the queue is empty" "select count(*) from pgmq.q_domain_events" 0
check_sql "no failing handler was marked processed" "select count(*) from processed_events" 0

echo "== scheduled"
call POST '/scheduled?job=push_receipts' "$SECRET" '{}'
check "scheduled runs push_receipts (notifications)" 200 \
  'r.ok && r.job === "push_receipts" && r.status === "succeeded" && typeof r.result.checked === "number"'
call POST /scheduled "$SECRET"
check "scheduled asks for a job and lists the registered ones" 400 \
  'r.error.code === "JOB_REQUIRED" && r.error.details.known.includes("subscription_renewal")'
call POST '/scheduled?job=campaign_schedule_tick' "$SECRET" '{}'
check "a job of a module not wired yet is unknown (rewards: item 16)" 404 'r.error.code === "JOB_NOT_FOUND"'
call POST '/scheduled?job=push_receipts' 'not-the-job-secret-0000' '{}'
check "scheduled refuses a wrong X-Job-Secret" 401 'r.error.code === "UNAUTHENTICATED"'

echo "skip razorpay-webhook: the payments module is not finished; item 16 adds the function"

echo "== stopping serve"
stop_serve INT
