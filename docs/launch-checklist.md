# Launch checklist

Phase 8 of the SPEC ("Launch readiness": security, performance and accessibility audits, load tests, runbooks, launch checklist) as a go/no-go list. Every status below was checked against the code on 2026-10-26 at commit `528b165` (twelve committed migrations: foundation to inventory; the mobile shell committed; the web app and the remaining modules still being built). Nothing is marked as passing on the strength of a plan.

Status values: **Pass** (verified here), **Fail** (verified problem, blocks launch), **Partial** (verified in part; the open part is listed), **Not started**, **Pending** (waits on a work item that is not finished).

## 1. Summary

| Area | Status | Blocking items |
| --- | --- | --- |
| Security (OWASP Top 10) | **Fail** | 10 worker SQL functions callable by `anon` and `authenticated` (A01); see section 2 |
| Performance budgets | Pending | public pages not built (items 20 and 31) |
| Load test | Not started | plan and script ready (section 4); needs staging with seed data |
| Accessibility | Partial | component-level work verified; page audits pending (item 31) |
| Backups and restore | Partial | restore drill tested locally; PITR, off-platform dumps and Storage backups not set up |
| Monitoring and alerting | Not started | error tracking, uptime and backlog alerts missing |
| Runbooks | Partial | six runbooks written; edge functions and jobs runbooks pending (item 17) |

## 2. Security: OWASP Top 10 review

Category names follow the OWASP Top 10:2025; check the list on owasp.org when you rerun the review. The database facts come from the audit in [runbooks/security-review.md](runbooks/security-review.md) section 1, run against a scratch database built from the committed migrations with Supabase's default privileges.

| Risk | What Pravah does | Evidence checked | Status | Open items |
| --- | --- | --- | --- | --- |
| A01 Broken Access Control | RLS on every table with membership and permission helpers (ADR-0006); permission checks in use cases and again in SQL functions (ADR-0005); public reads only through masked functions | 75 of 75 `public` tables have RLS; anon policies exist only on reference tables (`plans`, `plan_features`, `plan_limits`, `hsn_master`, `gst_rate_schedule`); every committed module has a pgTAP isolation suite (`select plan(n)` totals: foundation 22, identity-access 86, organizations 151, billing-plans 215, files 167, audit 138, notifications 84, customers 239, catalog 284, tax 143, accounting 228, inventory 197) | **Fail** | **Blocker:** `notifications_user_contacts`, `identity_due_deletions`, `notifications_due`, `notifications_enqueue`, `org_set_verified`, `org_set_plan_code`, `notifications_user_by_contact`, `notifications_member_user_ids`, `notifications_customer_users`, `identity_finalize_deletion` are `security definer` worker functions with no caller check that `anon` and `authenticated` can execute through PostgREST (revoked from `public` only); fix by revoking them by name. Also: 46 tables keep Supabase's default `anon` table grants (RLS blocks every row; revoke for defence in depth); 11 `app` helpers executable by `anon` (not exposed by the API) |
| A02 Security Misconfiguration | Deny-by-default RLS; worker tables without policies; headers and CSP planned in the web shell | 5 worker tables have RLS and no policy (`outbox_events`, `processed_events`, `idempotency_keys`, `document_sequences`, `notification_deliveries`); all 231 definer functions pin `search_path`; no views in `public`; `[api] max_rows = 1000` caps API responses; local `supabase/config.toml` has `[auth.captcha]` off and email confirmations off | Partial | Supabase default privileges (A01); security headers and CSP (web shell, pending); review the production project's Auth settings in its dashboard (CAPTCHA on, confirmations on) |
| A03 Software Supply Chain Failures | Lockfile committed and installed frozen; audit in CI; install scripts only for an allow-list | `.github/workflows/ci.yml` runs `pnpm install --frozen-lockfile` and `pnpm audit --audit-level=high --prod`; `pnpm-workspace.yaml` `allowBuilds` lists the only packages allowed to run install scripts and names exclusions from the minimum-release-age rule | Partial | Audit result not checked here (CI runs it); no SBOM or license policy; Dependabot or Renovate not configured |
| A04 Cryptographic Failures | Supabase Auth handles passwords and sessions (ADR-0013); signed, expiring URLs for private files; secrets kept out of the repository; mobile sessions in SecureStore | files: signed URLs (default 15 minutes, at most 7 days, `docs/modules/files.md`); `.gitignore` excludes `.env*`, keys and keystores; secret scan from the security runbook found nothing in tracked files; mobile session storage uses SecureStore (`apps/mobile/src/lib/secure-session-storage.test.ts`) | Partial | HMAC-signed invoice and voucher QR payloads arrive with sales and rewards (pending); TLS and encryption at rest are provider settings, not verifiable from the repository |
| A05 Injection | Zod contracts at every boundary; parameterised queries through supabase-js and SQL functions; closed dynamic SQL | Every committed module has `src/contracts`; dynamic SQL in the migrations uses `%I`, `execute ... using`, or whitelisted compilers (customers' segment DSL quotes literals, `app.billing_count_table` takes constants and is not executable by API roles); customers CSV export neutralises formula cells (`packages/modules/customers/src/domain/import.ts`) | Partial | Web output encoding and the CSP (web, pending); rerun the review for every new module |
| A06 Insecure Design | Atomic SQL functions for multi-table writes; idempotency keys; gapless numbering with row locks; server-side link codes (ADR-0074); maker-checker approval of journals and ledger integrity in SQL (accounting, ADR-0081) | Foundation `app.next_document_number`, `app.idempotency_store`; ADRs 0004, 0005, 0074, 0081 present | Partial | Anti-fraud for claims and vouchers, rate limits on claims, code validation and search (SPEC "Security") arrive with rewards and marketplace (pending) |
| A07 Authentication Failures | Supabase Auth: email, magic link, phone OTP, Google, TOTP MFA; session tracking and revocation; new-device alerts | local `supabase/config.toml`: minimum password length 8, refresh token rotation on, TOTP MFA enroll and verify on, `[auth.rate_limit]` set (sign-ins 30 per 5 minutes per IP); identity-access `identity_revoke_session`, `identity_revoke_other_sessions`; notifications template `login.new_device` (high priority) | Partial | CAPTCHA on sign-up and public forms not enabled; phone OTP needs an SMS provider (HANDOFF section 9); production Auth settings to review |
| A08 Software or Data Integrity Failures | Transactional outbox; handlers deduplicated by event id; append-only audit log; balanced journals enforced in SQL | `app.append_event` writes the outbox row in the caller's transaction; `processed_events` primary key `(event_id, handler_name)`; `audit_entries` raises `AUDIT_ENTRIES_IMMUTABLE` on update or delete | Partial | Payment webhook signature verification (payments, pending); the restored-database queue gap is handled by the restore runbook |
| A09 Security Logging and Alerting Failures | Audit trail with retention (3 years, 7 for financial actions, ADR-0122); correlation ids on events and audit entries; a `Logger` port in the kernel | `public.audit_entries` with actor, action, before/after, ip, device, `correlation_id`; `public.outbox_events.correlation_id`; kernel exports `Logger`, `MemoryLogger`, `noopLogger` | Partial | No error tracking yet (web Sentry adapter pending in the web shell; `@sentry/react-native` not installed, `apps/mobile/NEEDS.md`); no alerting (section 7) |
| A10 Mishandling of Exceptional Conditions | `Result` instead of exceptions; SQL errors as `CODE: message` mapped by adapters; RLS fails closed; bounded retries | `docs/CONVENTIONS.md` section 3; foundation `app.claim_outbox_batch` stops at 10 attempts; notification deliveries stop at `MAX_SEND_ATTEMPTS` (3); tax handlers refuse non-INR documents with `TAX_CURRENCY_MISMATCH` instead of writing bad rows | Partial | UI error boundaries (web and mobile items); the event worker's parking and alerting (item 17) |

Rerun this table before launch with every module and both apps finished, and attach the audit output.

## 3. Performance

Budgets from the SPEC ("Performance budgets"), with the web shell brief's bundle budgets:

| Target | Budget | How it is measured | Status |
| --- | --- | --- | --- |
| Lighthouse on public pages (mobile) | 95+ in Performance, Accessibility, Best Practices, SEO | `pnpm --filter @pravah/web lighthouse` (`lhci autorun`); runs in CI's `build-web` job, not blocking yet (`continue-on-error: true`) | Pending (items 20, 31) |
| Largest Contentful Paint | < 2.5 s | Lighthouse | Pending |
| Interaction to Next Paint | < 200 ms | Field data after launch; Lighthouse's Total Blocking Time as a lab proxy | Pending |
| Cumulative Layout Shift | < 0.1 | Lighthouse | Pending |
| JavaScript per route | 200 kB gzip public, 350 kB dashboard (web shell brief) | `pnpm --filter @pravah/web bundle:check` in CI | Pending (web shell) |
| Animations | 60 fps on a mid-range Android phone | manual profiling on a device | Not started (no device here) |
| Server response under load | p95 < 800 ms pages, < 300 ms generated files, < 1% errors | k6 thresholds (section 4) | Not started |
| Database | an index for every query path, no N+1 | `-- explain:` comments in migrations; `EXPLAIN` on the hottest queries with production-like volumes | Partial (indexes exist per module; no `EXPLAIN` pass under volume yet) |

Before launch: make Lighthouse blocking in CI once the public pages meet the budgets.

## 4. Load test plan

**Goal.** Show that the public, anonymous surface (marketplace home, directory, search, category pages, storefronts, product and offer pages, winners, draws and their verification page, claim entry, pricing, sitemap and robots, as listed in `docs/briefs/web-public.md`) holds the launch traffic with the server budgets above, and find the first bottleneck (Vercel functions, PostgREST, Postgres connections or CPU).

**Script.** [`scripts/load/k6-public.js`](../scripts/load/k6-public.js), for [k6](https://k6.io) (not a project dependency; install it on the machine that generates load). It weights the routes like real traffic (home 24%, storefront 18%, product 12%, directory and search 10% each, the rest smaller), sends English and Hindi `Accept-Language` headers, checks status, body and content type, and tags every request with its route so the thresholds and the summary are per route.

| Scenario | Command | Shape |
| --- | --- | --- |
| Smoke | `k6 run scripts/load/k6-public.js` | 1 user for 1 minute: the script, the seed and the routes work |
| Load | `k6 run -e SCENARIO=load -e TARGET_RPS=20 ...` | ramp to the target rate in 3 minutes, hold 10, ramp down |
| Spike | `k6 run -e SCENARIO=spike ...` | five times the target for 2 minutes (a campaign or draw announcement) |
| Soak | `k6 run -e SCENARIO=soak ...` | the target rate for 2 hours (leaks, connection exhaustion) |

Point it at a production build with seeded data: `-e BASE_URL=<staging origin> -e BUSINESS_SLUG=<storefront> -e PRODUCT_SLUG=<product> -e CAMPAIGN_ID=<live campaign> -e DRAW_ID=<completed draw> -e CATEGORY_KEY=<category>`. Routes whose parameters are missing are skipped and listed when the run starts.

**Pass criteria.** The thresholds in the script: fewer than 1% failed requests, more than 99% passing checks, page p95 under 800 ms and p99 under 1.5 s, sitemap and robots p95 under 300 ms. During the run also watch the Supabase dashboard (CPU, memory, connections, slow queries) and Vercel function durations; a run that passes the thresholds while the database is saturated is a fail.

**Target rate.** Set `TARGET_RPS` from the launch forecast (expected peak page views per second times 2 for headroom). Until there is a forecast, start at 20 and double until a threshold fails; record the highest passing rate.

**Status.** Not started. The script's syntax and its route selection were checked locally with stubbed k6 modules; k6 is not installed here and the public pages do not exist yet (item 20). Run it on staging after items 18 and 20 and record the results below.

| Date | Commit | Environment | Scenario and rate | Result |
| --- | --- | --- | --- | --- |
| | | | | |

## 5. Accessibility

Target: WCAG 2.2 AA on web; labels, large touch targets and system font scaling on mobile (SPEC "Accessibility").

| Check | Evidence | Status |
| --- | --- | --- |
| Design system components (keyboard, focus, roles, reduced motion) | `packages/ui-web` and `packages/ui-native` carry 38 test files; the web tests query by role and accessible name; components honour reduced motion (`prefers-reduced-motion` / reduced-motion hooks) | Partial (component level only) |
| Page-level automated checks (labels, heading order, contrast) on home, storefront, sign-in, dashboard home, invoice editor, campaign builder, wallet | the e2e brief's accessibility suite | Pending (item 31) |
| Lighthouse Accessibility 95+ on public pages | section 3 | Pending |
| Screen reader pass (VoiceOver, TalkBack) on the key journeys | manual | Not started |
| Hindi rendering and font scaling on mobile | manual on a device | Not started |

## 6. Backups and restore

| Check | Status | Notes |
| --- | --- | --- |
| Restore runbook tested | **Pass** (locally) | [runbooks/restore.md](runbooks/restore.md): `pg_dump`, drop, `pg_restore`, counts and content checksums identical for all 76 tables at `528b165` |
| Event queue survives a restore | **Fail, with a tested workaround** | logical dumps drop the pgmq queue and every state-changing SQL function then fails; the runbook's post-restore step recreates it and re-enqueues undispatched events |
| Point-in-time recovery on production | Not started | enable PITR on the production project and record the retention |
| Off-platform logical backups | Not started | schedule the `supabase db dump` commands in the restore runbook, encrypted, with retention |
| Storage (uploaded files) backups | Not started | database backups do not contain the files; see the restore runbook, section 6 |
| Restore drill against a production copy | Not started | quarterly; record time to restore and restore-point age |

## 7. Monitoring and alerting

| Signal | What exists | Status |
| --- | --- | --- |
| Error tracking (web, mobile, Edge Functions) | a `Logger` port in the kernel; the mobile shell reports errors to its structured logger (`LoggerErrorReporter`); a Sentry adapter is planned behind the same ports | Not started |
| Uptime | the web shell brief adds `app/api/health/route.ts` | Pending (web shell); then an external uptime check every minute |
| Event backlog | query in [runbooks/incidents.md](runbooks/incidents.md) section 4 | Not started as an alert: alert when undispatched events are older than 5 minutes or any event is parked |
| Scheduled jobs | `cron.job_run_details` (pg_cron) and the job-run records of platform-admin | Pending (item 17) |
| Database health | Supabase dashboard (CPU, connections, slow queries) | Not started as alerts |
| Product analytics | `AnalyticsPort` with a mock adapter (SPEC "Observability"; mobile `src/lib/analytics.ts`) | Partial |

## 8. Operations

| Runbook | Status |
| --- | --- |
| [Deploys](runbooks/deploys.md) | written; production migrations are still manual |
| [Migrations](runbooks/migrations.md) | written |
| [Incidents](runbooks/incidents.md) | written |
| [Backup and restore](runbooks/restore.md) | written and drilled locally |
| [Local development](runbooks/local-development.md) | written |
| [Security review](runbooks/security-review.md) | written, audit run on `528b165` |
| [Mobile release](runbooks/mobile-release.md) | written by the mobile shell item |
| Edge Functions and jobs (`docs/runbooks/edge-functions.md`, `docs/runbooks/jobs.md`) | Pending (item 17) |

## 9. Launch day

- [ ] Every row above is Pass, or its owner has accepted the risk in writing.
- [ ] The A01 blocker is fixed and the security audit shows no unguarded worker function.
- [ ] Production Supabase: PITR on, Auth settings reviewed (CAPTCHA, confirmations, SMS provider), secrets set, cron schedules registered.
- [ ] Vercel production variables set; preview deployments point at staging only.
- [ ] Load test passed on staging at the target rate within the last two weeks.
- [ ] On-call rota, status page and support contacts ready; incident runbook read by everyone on call.
- [ ] Rollback rehearsed: previous Vercel deployment promoted once on staging.
