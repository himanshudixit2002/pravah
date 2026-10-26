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
| - | customers module | done | 2210140 | review fixes finished: server-side link codes and QR links (ADR-0074), contact probe removed, order-independent sales facts, stale-merge refusal and fold-on-`CustomerMerged` rule (ADR-0075), composite same-org FKs, insert guard, formula-safe export, grant matrix test. 141 unit tests, 239 pgTAP assertions. Open: the SPEC example segment "spent over ₹10,000 in the last 90 days" needs a windowed-spend fact the brief does not list |
| - | catalog module | done | 8cd23f0 | review fixes finished (prices, publish flags, same-org FKs, category tree, tenant-safe publish), RLS reads need `product.view`, variant id checks, SQL import matches the TS importer. 174 unit tests, 284 pgTAP assertions |
| - | tax module | done | 41a9e56 | review fixes finished: GSTR-1 note routing, statutory GSTR-3B set-off (property-tested), void-before-invoice placeholder, paged ledger reads, atomic rate batches, INR-only ledger; contract suites at `@pravah/tax/testing` (ADR-0085). 233 unit tests, 143 pgTAP assertions |
| - | files module | done | fc586a7 | both blocking findings fixed and proven by tests: no anon or cross-tenant row reads (`files_public_ref` for public objects), split service-role storage and RLS db clients with row-before-URL ordering (ADR-0121); quota re-check on finalize; non-blocking findings fixed. 167 unit tests, 167 pgTAP assertions |
| - | audit module | done | 59aad70 | reviewed, 2 blocking findings fixed (cursor tiebreaker, purge function grants) |
| 2 | accounting module | done | fc3596d | finished and audited: maker-checker hole, register and event-ordering fixes, reverse-charge treatment; 17 tables under RLS, 22 security-definer functions, `accounting_settings` (ADR-0082). 186 TS files, 185 unit tests, 228 pgTAP assertions. Open: `TODO(later-stock-return-cogs)` (no event carries the cost of goods returned on a credit note); concurrent posting is not covered by pgTAP |
| 3 | inventory module | done | 353a71a | FIFO/weighted-average valuation, FEFO, transfers, reservations, serials; 11 tables, 24 security-definer SQL functions with row locks and per-document idempotency; SQL contracts for sales, purchasing and orders in ADR-0064 (incl. `inventory_return` for credit notes). 126 TS files, 122 unit tests, 197 pgTAP assertions. Follow-up: accounting's `TODO(later-stock-return-cogs)` can now consume `InventoryReturned` |
| 4 | sales module | in progress | | started early against the in-progress inventory module (`DB_TEST_WITH=inventory`); read `docs/handoff/sales-status.md` if it exists, finish, run its checks once inventory is committed |
| 5 | purchasing module | in progress | | started early against the in-progress inventory module (`DB_TEST_WITH=inventory`); read `docs/handoff/purchasing-status.md` if it exists, finish, run its checks once inventory is committed |
| 6 | marketplace module | in progress | | an agent was building it when the 2026-10-26 session hit its usage limit; work is saved but unfinished. Read `docs/handoff/marketplace-status.md` if it exists, audit against the brief, finish, run its checks |
| 7 | reporting module | done | 6647e53 | 33 idempotent order-independent projections (ADR-0127), report centre, insights, platform analytics; 25 tables, grants set by name with a grant-matrix test. 151 TS files, 210 unit tests, 219 pgTAP assertions. Item 16 wires `ReportFileStore` → files, `ReportDeliveryPort` → notifications, `CashPositionSource` → accounting; item 17 adds jobs `report_refresh` and `scheduled_reports` |
| 8 | platform-admin module | done | 4c7b13f | verification, suspension, blocklists, risk signals, moderation, impersonation tokens (ADR-0129), audit in the same transaction (ADR-0128). 144 TS files, 197 unit tests, 210 pgTAP assertions. REVIEW NEEDED: its migration redefines `app.is_member`, `has_permission`, `has_branch_access` and `member_organization_ids` to exclude suspended, closed and deleted organizations; confirm this against the SPEC (owners exporting data after closure, reinstatement requests) and run `pnpm test:db` once all modules are committed |
| 9 | payments module | in progress | | started early, domain first, against in-progress dependencies; read `docs/handoff/payments-status.md` if it exists, finish, run its checks once its dependencies are committed |
| 10 | rewards module | in progress | | started early, domain first, against in-progress dependencies; read `docs/handoff/rewards-status.md` if it exists, finish, run its checks once its dependencies are committed |
| 11 | reviews module | in progress | | built and passing (96 TS files, 217 unit tests, 182 pgTAP assertions) but not committed: the verified-purchase pgTAP section and the real column check of `app.reviews_check_invoice` wait for the sales migration; then type the sales lookup against `VerifyPurchaseQuery` and commit. See `docs/handoff/reviews-status.md` |
| 12 | orders-fulfillment module | in progress | | built and passing with `DB_TEST_WITH=sales,marketplace,payments` (126 TS files, 160 unit tests, 161 pgTAP assertions) but not committed until sales, marketplace and payments are; then wire the real `OrderInvoicing` (sales `CreateInvoiceFromOrder`) and `PaymentRefunds` (payments `RefundPayment`) adapters and run plain `scripts/status.sh`. Sales must not issue stock twice for order invoices (ADR-0076) |
| 13 | engagement module | in progress | | started early, domain first, against in-progress dependencies; read `docs/handoff/engagement-status.md` if it exists, finish, run its checks once its dependencies are committed |
| 14 | Web shell | in progress | | an agent was building it when the 2026-10-26 session hit its usage limit; work is saved but unfinished. Read `docs/handoff/web-shell-status.md` if it exists, audit against the brief, finish, run its checks |
| 15 | Mobile shell | done | d1b5889 | typecheck, lint, 89 Jest tests and the Android export pass; wired identity-access (client side), organizations, billing-plans, notifications, catalog; customers waits for server-side link flows. expo-doctor 19/20 (patch bumps need a dependency change). `TODO(later-bundle-fonts)`; `apps/mobile/NEEDS.md` lists missing optional packages |
| 16 | Wire every module into both apps | not started | | |
| 17 | Edge Functions, event worker, scheduled jobs | in progress | 0ab389a | worker and 12 scheduled jobs for the 13 committed modules; 99 tests and the 17-check smoke pass. Left: registries for modules still being built, the Razorpay webhook (payments), `export-user-data` (needs a files change), `depreciation_run` (needs a cross-organization sweep in accounting), report delivery (needs a `report.ready` notifications template). See `docs/handoff/edge-functions-status.md` |
| 18 | Demo seed data | not started | | |
| 19 | Web: sign-in, sign-up, onboarding | in progress | | started early alongside the unfinished web shell (docs: phase 1 only); read `docs/handoff/web-auth-onboarding-status.md` if it exists, then finish |
| 20 | Web: public marketplace | in progress | | started early alongside the unfinished web shell and marketplace module; read `docs/handoff/web-public-status.md` if it exists, then finish |
| 21 | Web: customer account | in progress | | started alongside the unfinished web shell; account, privacy and linked-business screens first, rewards/orders/engagement screens as those modules land. Read `docs/handoff/web-customer-status.md` if it exists |
| 22 | Web: dashboard home, company, team, settings, billing | in progress | | started early alongside the unfinished web shell (docs: phase 1 only); read `docs/handoff/web-dashboard-company-status.md` if it exists, then finish |
| 23 | Web: products, inventory, purchasing | in progress | | started early alongside the unfinished web shell; read `docs/handoff/web-dashboard-catalog-status.md` if it exists, then finish |
| 24 | Web: invoices, POS, orders, customers | in progress | | started alongside the unfinished web shell and sales/orders/payments modules; read `docs/handoff/web-dashboard-sales-status.md` if it exists, then finish |
| 25 | Web: accounting, reports, GST | in progress | | started early alongside the unfinished web shell; read `docs/handoff/web-dashboard-finance-status.md` if it exists, then finish |
| 26 | Web: campaigns, vouchers, claims, draws, loyalty, reviews | in progress | | started alongside the unfinished web shell and rewards/engagement modules; read `docs/handoff/web-dashboard-growth-status.md` if it exists, then finish |
| 27 | Web: platform admin console | in progress | | started alongside the unfinished web shell (platform-admin is committed); read `docs/handoff/web-admin-status.md` if it exists, then finish |
| 28 | Mobile: customer mode | in progress | | started on the finished shell; screens for unfinished modules are built last. Read `docs/handoff/mobile-customer-status.md` if it exists |
| 29 | Mobile: business mode | in progress | | started on the finished shell; screens for unfinished modules are built last. Read `docs/handoff/mobile-business-status.md` if it exists |
| 30 | Documentation | in progress | 800cae3 | phase 1 committed: link checker, six runbooks (restore drill tested), two guides, launch checklist, k6 script, ADR index, README run section. Phase 2 after the modules land: regenerate `docs/events.md` and `docs/erd.md`, refresh the HLD, guides for payment provider, rule condition/action, report and draw method, `docs/TODO.md`, clean-clone README check, final security audit and restore drill |
| 31 | End-to-end verification | not started | | |

## Cross-cutting fixes

- 76b1647: organizations, audit, identity-access and notifications no longer re-export Vitest contract suites from `src/index.ts`; they ship through test-only `@pravah/<module>/testing` entries (ADR-0085), guarded by an entry-points test.
- 32cc713: `scripts/db-test.sh` fails when pgTAP reports a stale plan or prints no plan line.

- Security: Supabase's default privileges grant every new `public` function and table to anon and authenticated, so functions revoked only from `public` stayed callable with the anon key. 73f8107 makes the pgTAP harness reproduce those default privileges; 4f44b8f revokes by name in identity-access, organizations, billing-plans, notifications, customers, catalog and inventory (grant-matrix tests in each) and adds `scripts/audit-grants.sh`. Still in progress: the foundation migration and the audit module's tables; every module still being built must set grants by name (their agents know).

## Blocked

Nothing blocked. Open design notes from the docs review: the root `tsconfig.scripts.json` extends `@pravah/config`, which the root package does not depend on (fix with the seed item's workspace install); adding a new notification channel type needs core edits in notifications (the SPEC wants a plug-in point); the tax port accepts only Indian GST state codes.

## Log

- 2026-10-21: hand-off from the Claude Code session. A background workflow was still finishing the wave-1 reviews and fixes and may have started later modules and the app shells, leaving uncommitted work. Start with Step 1 of `docs/HANDOFF.md`: the code, not this table, decides what is finished.
- 2026-10-22: the Claude Code session ended. Its last workflow was cut off by a usage limit: only the audit fix finished (committed as 59aad70). Files, customers, catalog, tax and accounting hold interrupted, uncommitted edits, described in the table above. Nothing else is running in this folder.
- 2026-10-26: new session (repository now at `/Users/himanshudixit/Developer/Products/pravah`; Colima and the Supabase stack were restarted and the images re-pulled). Finished and committed: the tax, files, catalog and customers fixes, Vitest contract suites moved out of four runtime entries, and the stricter `db-test.sh`. Work ran as parallel sub-agents in this checkout, one per item, each touching only its own files, with the coordinator verifying (`scripts/status.sh <item>`) and committing. The rules every sub-agent followed, plus the binding lessons learned this run, are in `docs/handoff/agent-rules.md`: give them to any agent you start. The usage limit stopped seven agents mid-item (accounting, inventory, reporting, marketplace, platform-admin, web shell, mobile shell); their partial work is saved, with status notes in `docs/handoff/<item>-status.md` where the agent managed to write one. Resume with HANDOFF Step 1, then build in dependency waves: (a) finish accounting, inventory, reporting, marketplace, platform-admin and the two shells; (b) sales and purchasing (need inventory); (c) payments, rewards and reviews (need sales; rewards and reviews also need platform-admin); (d) orders-fulfillment (needs payments and marketplace) and engagement (needs rewards); then items 16 onward in order. Remind rewards and engagement of ADR-0075 (fold per-customer rows on `CustomerMerged`). Before items 18 and 19, enable an SMS provider for phone OTP (HANDOFF section 9) and restart the stack only when no agent is running database tests.
- 2026-10-26 (later): usage limit reached while 19 agents were mid-item. Committed since the first log entry: accounting, inventory, reporting, mobile shell, edge functions (partial), docs phase 1, and the db-test harness that reproduces Supabase's default privileges (seven modules' pgTAP fail under it until the grants fix lands: identity-access, organizations, billing-plans, notifications, customers, catalog, inventory). In progress with uncommitted work on disk: marketplace, platform-admin, sales, purchasing, payments, rewards, reviews, orders-fulfillment, engagement, the web shell, web auth/onboarding, web company, web finance, web catalog, web public, mobile customer, mobile business, and the security grants fix. Each agent was asked to leave `docs/handoff/<item>-status.md` (security fix: `security-grants-status.md`). Not started: item 16 (wiring), 18 (seed: needs one offline `pnpm install` to link the new `packages/demo-data`), 21, 24, 26, 27, 31. To resume: run `bash scripts/status.sh <item>` per item, read its status note, finish it with an agent that follows `docs/handoff/agent-rules.md`, verify and commit; then continue the queue.
- 2026-10-26 (after the limit reset): all 18 stopped agents resumed from their transcripts; web admin console (27) and web sales (24) started.
