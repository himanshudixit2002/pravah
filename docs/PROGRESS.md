# Progress

Update this file after every item (see `docs/HANDOFF.md` section 7). The code is the source of truth: when in doubt, run `bash scripts/status.sh`.

Status values: done, in progress, not started, blocked.

## Foundation (finished before hand-off)

| Part | Status | Notes |
| --- | --- | --- |
| Monorepo, shared config, CI workflow, git hooks | done | Turborepo + pnpm 11, strict TypeScript 5.9, ESLint with layer boundaries |
| Kernel, events catalog, testing helpers, design tokens, db-types | done | 71 typed events |
| Supabase foundation migration and pgTAP harness | done | tenancy, RLS helpers, outbox on pgmq, gapless numbering, idempotency keys |
| Design systems `ui-web` and `ui-native` | done | reviewed and fixed |
| HLD, conventions, platform ADRs, briefs for every item | done | |

## Work queue

| # | Item | Status | Commit | Notes |
| --- | --- | --- | --- | --- |
| - | identity-access module | done | 5cdd79b | reviewed, no blocking findings |
| - | organizations module | done | 14e6f58 | reviewed, 3 blocking findings fixed |
| - | billing-plans module | done | 14e6f58 | reviewed, 2 blocking findings fixed |
| - | notifications module | done | 5cdd79b | reviewed, no blocking findings |
| - | customers module | in progress | 14e6f58 | implemented and committed; independent review was running at hand-off |
| - | catalog module | in progress | 14e6f58 | implemented and committed; independent review was running at hand-off |
| - | tax module | in progress | 14e6f58 | implemented and committed; independent review was running at hand-off |
| - | files module | in progress | 5cdd79b | review found 2 blocking issues (cross-tenant read of file rows, storage policy mismatch); fix was running at hand-off |
| - | audit module | in progress | 5cdd79b | review found 2 blocking issues (cursor tiebreaker, purge function callable by anyone); fix finished green at hand-off but is uncommitted |
| 2 | accounting module | in progress | | partial: 164 source files and a migration exist; pgTAP file and LLD missing |
| 3 | inventory module | not started | | |
| 4 | sales module | not started | | |
| 5 | purchasing module | not started | | |
| 6 | marketplace module | not started | | |
| 7 | reporting module | not started | | |
| 8 | platform-admin module | not started | | |
| 9 | payments module | not started | | |
| 10 | rewards module | not started | | |
| 11 | reviews module | not started | | |
| 12 | orders-fulfillment module | not started | | |
| 13 | engagement module | not started | | |
| 14 | Web shell | not started | | the previous session may have started it; check `apps/web` |
| 15 | Mobile shell | not started | | the previous session may have started it; check `apps/mobile` |
| 16 | Wire every module into both apps | not started | | |
| 17 | Edge Functions, event worker, scheduled jobs | not started | | |
| 18 | Demo seed data | not started | | |
| 19 | Web: sign-in, sign-up, onboarding | not started | | |
| 20 | Web: public marketplace | not started | | |
| 21 | Web: customer account | not started | | |
| 22 | Web: dashboard home, company, team, settings, billing | not started | | |
| 23 | Web: products, inventory, purchasing | not started | | |
| 24 | Web: invoices, POS, orders, customers | not started | | |
| 25 | Web: accounting, reports, GST | not started | | |
| 26 | Web: campaigns, vouchers, claims, draws, loyalty, reviews | not started | | |
| 27 | Web: platform admin console | not started | | |
| 28 | Mobile: customer mode | not started | | |
| 29 | Mobile: business mode | not started | | |
| 30 | Documentation | not started | | |
| 31 | End-to-end verification | not started | | |

## Blocked

Nothing yet.

## Log

- 2026-10-21: hand-off from the Claude Code session. A background workflow was still finishing the wave-1 reviews and fixes and may have started later modules and the app shells, leaving uncommitted work. Start with Step 1 of `docs/HANDOFF.md`: the code, not this table, decides what is finished.
