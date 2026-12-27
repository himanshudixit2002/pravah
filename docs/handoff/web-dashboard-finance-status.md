# web-dashboard-finance (item 25) status

Snapshot while finishing; nothing committed. Files: `apps/web/src/features/{accounting,reports,gst}/**`,
`apps/web/src/app/(dashboard)/app/[orgSlug]/{accounting,reports,gst}/**`, `apps/web/e2e/dashboard-finance.spec.ts`,
`dashboard.{accounting,reports,gst}` in `messages/*.json`, `SHELL_REQUESTS.md` (finance #1-7).

## Done
- Accounting: overview, chart, journals (list/new/detail/recurring, Tally export), banking (accounts, petty cash, transfers, rules), statement import wizard, reconciliation, periods (lock, close year, opening balances), budgets, fixed assets, ledgers + statement PDF.
- Reports: center (container.reporting + finance definitions registered per request), generic runner (JSON Schema form, CSV/PDF, Excel `TODO(later-xlsx-export)`), 12 dedicated views with lazy charts, drill-down, compare, branch scope, export routes.
- GST: GSTR-1, GSTR-3B, HSN, JSON export, checklist, regular/composition badge.
- `getAccounting()` = `container.accounting`; ACCT messages come from `errors` (feature copies removed).
- Tests: 34 finance tests pass; e2e spec written (needs seed item 18).

## Left
1. tsc + eslint on finance folders after the last refactor; prettier.
2. Full web checks when the other surfaces typecheck: `bash scripts/with-lock.sh web-build bash scripts/status.sh web`.
3. Delete this file; final report.
