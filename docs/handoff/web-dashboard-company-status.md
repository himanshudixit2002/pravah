# web-dashboard-company (item 22): hand-off status

Nothing committed. Files: `apps/web/src/features/{company,settings,team,billing}/**`, routes under
`apps/web/src/app/(dashboard)/app/[orgSlug]/{settings,team,billing,company}/**`, namespace
`dashboard.company` in `messages/*.json` (merged from fragments with a script that rewrites only
`dashboard.company` / `dashboard.home`), entries in `apps/web/SHELL_REQUESTS.md`.

## Done
- Shared (`features/company/shared`): `applyActionError`, keyed Zod errors (`KEYED_ERRORS` + `useFormErrorTranslator`), form fields, `useActionRunner`, `requireOrgPermission`/`combine`, page skeletons, test utils.
- Settings (8 tabs, `?tab=`): document series with live "INV/2026-27/0001" preview, fiscal year, tax (GSTIN/PAN/state rules), locale, payment terms, templates + brand (logo upload, colour), business + personal notification prefs, data export (audit CSV), two-step account closure.
- Team: members table (role, branch scope, status, actions: change role, branch access, suspend/reactivate, remove), invite dialog + `/team/invite`, pending invites + revoke; `/team/roles` (built-in explained, custom list), role builder `/team/roles/new` and `/[roleId]`.
- Billing: current plan, usage meters (warn 80 %, upgrade at limit), plan comparison, plan-change dialog with proration preview (`?plan=` opens it), cancel, trial/dunning/scheduled banners, platform invoices table.
- Company: profile + contact + social, brand, delivery/service areas, main-branch hours & holidays editor, verification card (latest request read via the module's repository, see SHELL_REQUESTS #3); `/company/branches` (create/edit in a sheet with map pin, hours; deactivate/reactivate).
- Home `/app/[orgSlug]`: reporting wired in `features/dashboard-home/server/reporting.ts` (member RLS client; refusing file/delivery ports): KPI cards (count-up, delta vs previous period, invert for costs), lazy sales trend, top products/customers (names via customers repo), low stock (catalog snapshots), campaigns, draws, tasks & alerts (reporting + billing/onboarding/invites), onboarding checklist, plan usage, `?period=` picker, dnd-kit widget board + move buttons saving via `SaveWidgetLayout`.
- Audit `/audit`: URL filters (action prefix/exact, subject, actor type, org-time-zone dates), keyset pages, expandable entries with before/after diff viewer, CSV export of the filtered log.

## Left
1. `/accountant` pages (client list from memberships; accounting flags need `accounting` wired; `TODO(later-accountant-queries)` read-only view), replacing the shell's ComingSoon `accountant/page.tsx`.
2. `/storefront`, `/announcements` need `marketplace` (not exported yet); billing "pay" needs `payments`.
3. `e2e/dashboard-company.spec.ts` (needs seed item 18; say so in its header).
4. Run full web checks once the shell passes `bash scripts/status.sh web`; `pnpm prettier --write` my paths.

## Checks (last run)
- `vitest run src/features/{settings,company,team,billing}`: pass (22 files, 84 tests).
- `tsc --noEmit` (after `next typegen`): no errors in my files. ESLint on my features and routes: pass.
