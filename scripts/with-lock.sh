#!/usr/bin/env bash
# Runs a command while holding a named, repo-local lock, so parallel agents never run two
# `next build` or Playwright servers at once (they share apps/web/.next and port 3000).
#
#   scripts/with-lock.sh web-build pnpm --filter @pravah/web build
#   scripts/with-lock.sh web-e2e pnpm --filter @pravah/web test:e2e
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NAME="${1:?usage: scripts/with-lock.sh <lock-name> <command...>}"
shift
LOCK="$ROOT/.locks/$NAME.lock"
mkdir -p "$ROOT/.locks"
WAITED=0
until mkdir "$LOCK" 2>/dev/null; do
  OWNER="$(cat "$LOCK/pid" 2>/dev/null || true)"
  if [[ -n "$OWNER" ]] && ! kill -0 "$OWNER" 2>/dev/null; then
    rm -rf "$LOCK"
    continue
  fi
  if (( WAITED % 60 == 0 )); then echo "with-lock: waiting for '$NAME' (held by pid ${OWNER:-?})" >&2; fi
  sleep 5
  WAITED=$((WAITED + 5))
done
echo $$ > "$LOCK/pid"
trap 'rm -rf "$LOCK"' EXIT
"$@"
