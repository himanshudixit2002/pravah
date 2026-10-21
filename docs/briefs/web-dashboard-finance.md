# web-dashboard-finance brief

Owns `apps/web/src/app/(dashboard)/app/[orgSlug]/{accounting,reports,gst}/**`, `src/features/accounting/**`, `src/features/reports/**`, `src/features/gst/**`, message namespace `dashboard.accounting`, `dashboard.reports`, `dashboard.gst`; e2e `e2e/dashboard-finance.spec.ts`. Read `_web-common.md`. Modules: accounting, tax, reporting, files, notifications (scheduled reports), billing-plans (features accounting.basic/full/advanced gate screens with upgrade prompts).

## Pages

- `/accounting`: overview (cash and bank balances, receivables/payables aging, recent journals, unreconciled count), `/accounting/chart` (tree by type/group, create custom accounts, templates), `/accounting/journals` (list, manual journal form with balanced-entry live check, attachments, approve, reverse, recurring journals), `/accounting/banking` (accounts, statement import wizard CSV with column mapping → preview → commit, auto-categorise, transfers, petty cash), `/accounting/banking/[accountId]/reconcile` (two-pane matching UI: statement lines vs ledger entries, suggestions, create expense from line, finish reconciliation with difference), `/accounting/periods` (lock/unlock, fiscal year close wizard, opening balances import), `/accounting/budgets` (grid vs actuals), `/accounting/assets` (fixed asset register, depreciation schedule table, run depreciation), customer/vendor ledgers and statements (print/PDF).
- `/reports`: report center listing every registered report (accounting, sales, inventory, tax, customer, campaign) with categories, parameters form generated from the report's Zod schema, results table with drill-down links to source transactions, period comparison toggle, per-branch/consolidated, saved filters, schedule email delivery, export CSV/Excel/PDF (CSV + PDF implemented; Excel shows "coming soon" tied to `TODO(later-xlsx-export)`). Dedicated views with charts for P&L, Balance Sheet, Cash Flow, Trial Balance, General Ledger, Day Book.
- `/gst`: GSTR-1 and GSTR-3B summaries for a period, HSN summary, export JSON, filing checklist, composition/regular indicator.

## Tests

RTL: manual journal balance validation, statement column mapping, reconciliation matching state, report parameter form generation. Playwright: post a manual journal, import a CSV statement and match a line, lock a period (and see the locked badge), open P&L for the seeded data and drill into a number, export a CSV.
