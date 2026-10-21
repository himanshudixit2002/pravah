# web-admin brief

Owns `apps/web/src/app/(admin)/admin/**` (pages), `src/features/admin/**`, message namespace `admin`; e2e `e2e/admin.spec.ts`. Read `_web-common.md`. Modules: platform-admin, reporting (platform analytics), billing-plans (plan editor), organizations, audit, files.

## Pages

`/admin` (platform analytics: MRR, active businesses, GMV, campaign volume, signups chart), `/admin/businesses` (search, filters, detail drawer with plan/status/usage/verification; plan override; suspend/reactivate with reason), `/admin/verification` (queue with document viewer, approve/reject with reason), `/admin/plans` (edit features/limits/prices with diff preview; changes need no deploy), `/admin/settings` (global settings form from the Zod schema), `/admin/categories` (taxonomy tree editor), `/admin/moderation` (cases by subject type, preview content, decide), `/admin/fraud` (risk signals triage, blocklists CRUD), `/admin/impersonate` (start "view as" with consent reference, time-box, banner shown in the impersonated session with "end" action; every action audited), `/admin/health` (queue depth, outbox backlog, failed events with retry, cron job runs, edge function status), `/admin/jobs` (job run history), `/admin/webhooks` (payment event logs with payload viewer and replay).

## Tests

RTL: plan editor diff, moderation decision form, blocklist value normalisation display. Playwright: seeded platform admin signs in, approves a seeded verification request (badge appears on storefront), edits Starter plan limit, views health page.
