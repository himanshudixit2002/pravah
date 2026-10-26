#!/usr/bin/env bash
# Static checks and unit tests of the Edge Functions:
#
#   bash supabase/functions/_build/check.sh
#
# supabase/functions is not a workspace package (adding one needs `pnpm install`), so it uses the
# root TypeScript and tsx, and the catalog ESLint and Vitest installed for @pravah/events.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT"
TOOLS="$ROOT/packages/events/node_modules/.bin"

echo "== typecheck: functions and tests"
pnpm exec tsc -p supabase/functions/tsconfig.json
echo "== typecheck: runtime code without Node types"
pnpm exec tsc -p supabase/functions/tsconfig.runtime.json
echo "== typecheck: bundler"
pnpm exec tsc -p supabase/functions/_build/tsconfig.json
echo "== lint"
(cd supabase/functions && "$TOOLS/eslint" . --max-warnings 0)
echo "== unit tests"
"$TOOLS/vitest" run --root supabase/functions
echo "== bundle"
pnpm exec tsx supabase/functions/_build/bundle.ts
echo "functions-check: PASS"
