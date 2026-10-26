#!/usr/bin/env bash
# Audits what the anonymous role can reach in schema public of a local database: every function anon
# may EXECUTE and every table, view or sequence anon holds any privilege on (column grants included),
# compared against scripts/audit-grants.allow. Exits 1 on anything not allowlisted, 0 when clean.
#
#   bash scripts/audit-grants.sh                 audits the main local database (container supabase_db_pravah)
#   AUDIT_DB=<name> bash scripts/audit-grants.sh  audits another database in the same container
#   DB_CONTAINER=<name>                           overrides the container
#
# Why: Supabase's default privileges grant EXECUTE on every new function and every privilege on every
# new table and sequence in public to anon, authenticated and service_role, so a migration that only
# revokes from PUBLIC leaves the anon key able to call worker-only functions. Migrations must revoke by
# name; this script catches what slipped through.
#
# It audits whatever is applied in that database and changes nothing: it runs read-only catalog queries,
# never resets, migrates or writes. The main database keeps the migration versions it was last reset
# with, so expect its findings to differ from the working tree until the next `pnpm db:reset`. To audit
# the working tree without touching the main database, apply the migrations to a throwaway database
# (as scripts/db-test.sh does) and point AUDIT_DB at it.
# Objects owned by extensions (pgTAP, pg_trgm, citext, ...) are skipped: their grants are the
# extension's. Only anon is audited: authenticated is the signed-in API role and is checked per module
# by the pgTAP grant matrices.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ALLOW="${AUDIT_GRANTS_ALLOW:-$ROOT/scripts/audit-grants.allow}"
CONTAINER="${DB_CONTAINER:-supabase_db_pravah}"
DB="${AUDIT_DB:-postgres}"

if [[ ! -f "$ALLOW" ]]; then
  echo "audit-grants: allowlist $ALLOW not found" >&2
  exit 2
fi
if ! docker ps --format '{{.Names}}' | grep -qx "$CONTAINER"; then
  echo "audit-grants: container $CONTAINER is not running (start it with: pnpm db:start)" >&2
  exit 2
fi

# Validate the allowlist: four fields and a reason on every entry.
BAD=$(awk -F'|' '
  /^[[:space:]]*(#|$)/ { next }
  {
    for (i = 1; i <= NF; i++) { gsub(/^[[:space:]]+|[[:space:]]+$/, "", $i) }
    if (NF != 4 || $1 !~ /^(function|table|sequence)$/ || $2 == "" || $3 == "" || $4 == "") print FILENAME ":" NR ": " $0
  }' "$ALLOW")
if [[ -n "$BAD" ]]; then
  echo "audit-grants: malformed allowlist entries (want: kind | object | privileges | reason):" >&2
  echo "$BAD" >&2
  exit 2
fi

# kind|object|privileges for everything anon can reach. search_path = pg_catalog makes regprocedure
# print schema-qualified names, matching the allowlist.
ACTUAL=$(docker exec -i "$CONTAINER" psql -U postgres -d "$DB" -X -q -At -F '|' -v ON_ERROR_STOP=1 <<'SQL'
set search_path = pg_catalog;
with tbl_privs as (
  select array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES'] as column_level,
         array['DELETE', 'TRUNCATE', 'TRIGGER']
           || case when current_setting('server_version_num')::int >= 170000 then array['MAINTAIN'] else array[]::text[] end
           as table_level
), found as (
  select 'function' as kind, p.oid::regprocedure::text as object, 'EXECUTE' as privs
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
    and has_function_privilege('anon', p.oid, 'EXECUTE')
  union all
  select 'table', format('%I.%I', n.nspname, c.relname),
    array_to_string(array(
      select x from unnest(t.column_level) x where has_any_column_privilege('anon', c.oid, x)
      union all
      select x from unnest(t.table_level) x where has_table_privilege('anon', c.oid, x)), ',')
  from pg_class c join pg_namespace n on n.oid = c.relnamespace cross join tbl_privs t
  where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
    and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
  union all
  select 'sequence', format('%I.%I', n.nspname, c.relname),
    array_to_string(array(
      select x from unnest(array['USAGE', 'SELECT', 'UPDATE']) x where has_sequence_privilege('anon', c.oid, x)), ',')
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'S'
    and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
)
select kind, object, privs from found where privs <> '' order by kind, object;
SQL
)

# Compare: a privilege anon holds that the allowlist does not grant is a finding; an allowlist entry anon
# no longer holds is reported as a note (the database may predate the entry, or the grant was removed).
REPORT=$(awk -F'|' -v allow="$ALLOW" '
  function trim(s) { gsub(/^[[:space:]]+|[[:space:]]+$/, "", s); return s }
  BEGIN {
    while ((getline line < allow) > 0) {
      if (line ~ /^[[:space:]]*(#|$)/) continue
      n = split(line, f, "|")
      key = trim(f[1]) "|" trim(f[2])
      allowed[key] = toupper(trim(f[3]))
      seen[key] = 0
    }
  }
  {
    key = $1 "|" $2
    m = split($3, have, ",")
    extra = ""
    for (i = 1; i <= m; i++) {
      if (!(key in allowed) || index("," allowed[key] ",", "," have[i] ",") == 0) extra = extra (extra == "" ? "" : ",") have[i]
    }
    if (key in seen) seen[key] = 1
    if (extra != "") { print "UNEXPECTED " $1 " " $2 " anon: " extra; bad++ }
  }
  END {
    for (k in seen) if (!seen[k]) { split(k, p, "|"); print "note       allowlisted " p[1] " " p[2] " is not reachable by anon here" }
    exit (bad > 0 ? 1 : 0)
  }' <<<"$ACTUAL") && STATUS=0 || STATUS=$?

if [[ -n "$REPORT" ]]; then echo "$REPORT" | sort; fi
COUNT=$(grep -c . <<<"$ACTUAL" || true)
if [[ $STATUS -eq 0 ]]; then
  echo "audit-grants: PASS ($DB: $COUNT anon-reachable objects, all allowlisted)"
else
  echo "audit-grants: FAIL ($DB: anon reaches objects that $(basename "$ALLOW") does not list; revoke them by name in their migration)"
fi
exit "$STATUS"
