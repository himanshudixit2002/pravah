#!/usr/bin/env bash
# Prints the real state of the project: per module, which deliverables exist and which checks pass;
# per app, which checks pass. The code is the source of truth, not docs/PROGRESS.md.
#
#   bash scripts/status.sh            every module and app, running all checks (slow: 10-20 minutes)
#   bash scripts/status.sh --quick    files only, no checks (seconds)
#   bash scripts/status.sh sales      one module (or `web`, `mobile`), running its checks
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
MODE="${1:-all}"

check() { if "$@" >/dev/null 2>&1; then echo pass; else echo FAIL; fi; }

module_row() {
  local m="$1" run="$2"
  local dir="packages/modules/$m"
  local files mig pgtap lld tc li te db state
  files=$(find "$dir/src" -name '*.ts' 2>/dev/null | wc -l | tr -d ' ')
  mig=no; for f in supabase/migrations/*_"$m".sql; do [ -e "$f" ] && mig=yes; done
  pgtap=$([ -f "supabase/tests/$m.sql" ] && echo yes || echo no)
  lld=$([ -f "docs/modules/$m.md" ] && echo yes || echo no)
  if [ "$files" -le 2 ]; then state="not started"; else state="in tree"; fi
  if [ -n "$(git status --porcelain -- "$dir" "supabase/tests/$m.sql" "docs/modules/$m.md" supabase/migrations/*_"$m".sql 2>/dev/null)" ]; then
    state="$state, uncommitted"
  fi
  if [ "$run" = yes ] && [ "$files" -gt 2 ]; then
    tc=$(check pnpm --filter "@pravah/$m" typecheck)
    li=$(check pnpm --filter "@pravah/$m" lint)
    te=$(check pnpm --filter "@pravah/$m" test)
    if [ "$mig" = yes ] && [ "$pgtap" = yes ]; then db=$(check bash scripts/db-test.sh "$m"); else db=missing; fi
  else
    tc=-; li=-; te=-; db=-
  fi
  printf "%-20s %6s %4s %6s %4s %-10s %-6s %-6s %-8s %s\n" "$m" "$files" "$mig" "$pgtap" "$lld" "$tc" "$li" "$te" "$db" "$state"
}

app_row() {
  local app="$1" extra="$2"
  local tc li te bu
  tc=$(check pnpm --filter "@pravah/$app" typecheck)
  li=$(check pnpm --filter "@pravah/$app" lint)
  te=$(check pnpm --filter "@pravah/$app" test)
  bu=$(check bash -c "$extra")
  printf "%-20s typecheck=%s lint=%s test=%s %s\n" "$app" "$tc" "$li" "$te" "build=$bu"
}

header() {
  printf "%-20s %6s %4s %6s %4s %-10s %-6s %-6s %-8s %s\n" MODULE FILES MIG PGTAP LLD TYPECHECK LINT TEST DBTEST STATE
}

case "$MODE" in
  --quick)
    header
    for d in packages/modules/*/; do module_row "$(basename "$d")" no; done
    ;;
  web)
    app_row web "pnpm --filter @pravah/web build"
    ;;
  mobile)
    app_row mobile "pnpm --filter @pravah/mobile export:check"
    ;;
  all)
    if ! docker ps --format '{{.Names}}' 2>/dev/null | grep -q '^supabase_db_'; then
      echo "Local Supabase is not running: database tests will fail. Start it with: pnpm db:start" >&2
    fi
    header
    for d in packages/modules/*/; do module_row "$(basename "$d")" yes; done
    echo
    for p in kernel events testing design-tokens ui-web ui-native; do
      printf "%-20s typecheck=%s lint=%s test=%s\n" "$p" "$(check pnpm --filter "@pravah/$p" typecheck)" "$(check pnpm --filter "@pravah/$p" lint)" "$(check pnpm --filter "@pravah/$p" test)"
    done
    echo
    app_row web "pnpm --filter @pravah/web build"
    app_row mobile "pnpm --filter @pravah/mobile export:check"
    echo
    echo "edge functions: $(find supabase/functions -name 'index.ts' 2>/dev/null | wc -l | tr -d ' ') function entry points"
    echo "seed script:    $([ -f scripts/seed.ts ] && echo present || echo missing)"
    echo "web e2e specs:  $(find apps/web/e2e -name '*.spec.ts' 2>/dev/null | wc -l | tr -d ' ')"
    ;;
  *)
    header
    module_row "$MODE" yes
    ;;
esac
