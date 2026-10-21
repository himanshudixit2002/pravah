# accounting brief

Wave 1 · `@pravah/accounting` · migration `20261021011000_accounting.sql` · pgTAP `supabase/tests/accounting.sql` · LLD `docs/modules/accounting.md` · ADR range 0080-0084

## Scope (SPEC: Accounting and GST → Ledger, Banking, Reports; Payments → gateway fee entries; ADR-0012 reward treatments)

Full double-entry accounting a chartered accountant would trust: chart of accounts with templates per business type (retail, food, services) plus custom accounts/groups under Assets, Liabilities, Equity, Income, Expenses; journals with balanced-entry enforcement in the database; automatic posting from events (table in SPEC + ADR-0012); manual journals with optional approval, recurring journals, attachments; immutability (posted entries never change; reversals only); period locks and fiscal year close with opening balances; opening balance import; bank and cash accounts; statement import (CSV now, Excel via port) with rule-based auto-categorisation, matching and reconciliation; transfers and petty cash; receivables/payables aging; customer and vendor ledgers/statements; reports: P&L, Balance Sheet, Cash Flow (indirect), Trial Balance, General Ledger, Day Book, sales/purchase registers, tax summary, expenses by category, period comparison, per branch and consolidated; drill-down to source transactions; budgets vs actuals; fixed-asset register with SLM and WDV depreciation schedules; multi-currency model designed (exchange rates, realized/unrealized gain accounts) but not built (`TODO(later-multi-currency)`); Tally export through an `AccountingExportAdapter` port with a `TallyXmlExporter` producing Tally-compatible vouchers XML for journals (best effort) and `TODO(later-tally-verify)`.

## Depends on

Foundation. Events from sales, purchasing, payments, inventory, rewards, engagement. Consumed by: reporting (read models), platform-admin (accountant workspace lives in web, backed by your queries).

## Public API (minimum)

- Domain: `Account` (code, name, type, group, isSystem, normalBalance), `ChartTemplate`, `Journal` aggregate (lines with account, debit/credit Money, branch, party ref, tax ref; invariant Σdebit = Σcredit and ≥ 2 lines; status draft|pending_approval|posted|reversed; `reverse()` creates the mirror), `Period` (open|locked), `FiscalYear`, `BankAccount`, `BankStatementLine` (imported, status unmatched|matched|excluded), `ReconciliationRule` (match by amount±tolerance, narration regex, counterparty → account), `Budget`, `FixedAsset` with `depreciationSchedule(method, cost, salvage, lifeYears, startDate, fyStartMonth)` pure and property-tested (total depreciation = cost − salvage; never negative book value).
- Posting rules: `PostingRuleRegistry` keyed by event name → builder producing journal lines from the event payload + account mapping (`AccountMapping` per org: AR, AP, Sales, GST Output per type, GST Input, Cash, Bank per bank account, COGS, Inventory, Discount Allowed, Promotional Expense, Loyalty Liability, Loyalty Expense, Bank Charges, Rounding Off, Opening Balance Equity). New event = new registration.
- Ports: `AccountRepository`, `JournalRepository`, `PeriodRepository`, `BankAccountRepository`, `StatementRepository`, `BudgetRepository`, `FixedAssetRepository`, `ReportReadModel`, `AccountingExportAdapter`.
- Use cases: `InitializeChart(orgId, templateKey)` (idempotent), `CreateAccount`, `PostManualJournal` (optional approval when org setting requires; permission `ledger.post`), `ApproveJournal`, `ReverseJournal`, `CreateRecurringJournal` + `RunRecurringJournals` (job), `LockPeriod`/`UnlockPeriod` (`period.lock`; emits `PeriodLocked`), `CloseFiscalYear` (posts closing entries to retained earnings, opens next year with opening balances), `ImportOpeningBalances`, `CreateBankAccount`, `ImportBankStatement` (CSV columns: date, narration, debit, credit, balance; preview + commit), `AutoCategorize`, `MatchStatementLine` (to journal/payment or create expense), `Reconcile` (closing balance check), `RecordTransfer`, `GetTrialBalance`, `GetProfitAndLoss`, `GetBalanceSheet`, `GetCashFlow`, `GetGeneralLedger(account)`, `GetDayBook`, `GetSalesRegister`, `GetPurchaseRegister`, `GetAging(receivable|payable)`, `GetPartyStatement`, `GetExpensesByCategory`, `ComparePeriods`, `SetBudget`, `GetBudgetVsActual`, `AddFixedAsset`, `RunDepreciation` (job, monthly), `ExportToTally`.
- Event handlers (names `accounting.on<Event>`): `InvoiceIssued`, `InvoiceVoided` (reverse), `CreditNoteIssued`, `InvoicePaymentRecorded` (Dr Bank/Cash Cr AR; method→account), `PaymentCaptured` (gateway fee: Dr Bank Charges Cr Bank when fee present; for platform_billing flow skip), `PaymentRefunded`, `InventoryIssued` (COGS), `GoodsReceived` (Dr Inventory Cr GRNI), `VendorBillRecorded`, `VendorBillPaid`, `ExpenseRecorded`, `VoucherRedeemed` (per ADR-0012 treatment), `PrizeFulfilled`, `PointsEarned`/`PointsRedeemed`/`PointsExpired` (liability model, value from payload), `OrganizationCreated` (initialize chart from business type).
- Contracts: DTOs for accounts, journals, reports (rows with drill-down refs), statements, budgets, assets.

## Tables

- `accounts` (id, organization_id, code, name, type asset|liability|equity|income|expense, group_key, parent_id, is_system, system_key (ar, ap, sales, gst_output_cgst, ..., null), normal_balance debit|credit, is_bank, is_cash, currency, is_active, version, audit; unique (organization_id, code)).
- `fiscal_years` (id, organization_id, label, start_date, end_date, status open|closed), `accounting_periods` (id, organization_id, fiscal_year_id, start_date, end_date, status open|locked, locked_by, locked_at; exclusion constraint on overlapping ranges per org).
- `journals` (id, organization_id, number (series `JV` via `app.next_document_number` on post), journal_date, period_id, status, source_type, source_id, narration, branch_id, posted_at, posted_by, reversed_by_journal_id, reverses_journal_id, attachment_file_ids uuid[], created_by, version, audit; unique (organization_id, source_type, source_id) where source_type is not null → idempotent auto-posting).
- `journal_lines` (id, journal_id, organization_id, line_no, account_id, debit_minor, credit_minor, currency, branch_id, party_type customer|vendor|null, party_id, tax_type, tax_rate_bp, narration; check exactly one of debit/credit > 0).
- Balanced-journal enforcement: a constraint trigger (deferrable initially deferred) on `journal_lines` that raises when Σdebit ≠ Σcredit for a posted journal; a trigger forbidding update/delete of posted journals and their lines; a trigger refusing posts into locked periods.
- `account_balances` materialised read model (organization_id, account_id, period_id, debit_minor, credit_minor) maintained by trigger on posted lines (fast trial balance).
- `bank_accounts` (id, organization_id, account_id, name, bank_name, account_number_masked, ifsc, upi_id, opening_balance_minor, currency, is_petty_cash, version, audit).
- `bank_statement_imports` (id, organization_id, bank_account_id, file_id, imported_rows, status), `bank_statement_lines` (id, import_id, bank_account_id, organization_id, txn_date, narration, debit_minor, credit_minor, balance_minor, status, matched_journal_id, matched_payment_id, category_account_id, fingerprint unique per bank account).
- `reconciliation_rules` (id, organization_id, bank_account_id null, pattern, match_type contains|regex, account_id, party_type, priority).
- `reconciliations` (id, organization_id, bank_account_id, statement_date, statement_balance_minor, ledger_balance_minor, difference_minor, status, completed_at).
- `recurring_journals` (id, organization_id, template jsonb, schedule rrule-like text, next_run_at, last_run_at, is_active).
- `budgets` (id, organization_id, fiscal_year_id, account_id, branch_id, period_amounts jsonb).
- `fixed_assets` (id, organization_id, name, asset_account_id, depreciation_account_id, accumulated_account_id, cost_minor, salvage_minor, purchase_date, method slm|wdv, life_years, rate_bp, status active|disposed, disposed_at, disposal_value_minor) + `depreciation_entries` (asset_id, period_id, amount_minor, journal_id).
- `exchange_rates` (base, quote, rate numeric(18,8), as_of) — model only.

## RLS

`ledger.view` read; `ledger.post` write journals; `period.lock` periods; `bank.reconcile` statements/reconciliations; platform admin read. Accountant role works through the same permissions.

## SQL functions

- `acct_post_journal(p_org, p_journal jsonb)`: validates balance, period open, account existence/type, assigns number, inserts, updates balances, appends `JournalPosted` (and is the only insert path for posted journals).
- `acct_reverse_journal(p_journal_id, p_date, p_reason)`.
- `acct_lock_period(p_period_id)`, `acct_unlock_period`, `acct_close_fiscal_year(p_fy_id)`.
- `acct_trial_balance(p_org, p_from, p_to, p_branch)` and `acct_pl`, `acct_balance_sheet(p_org, p_as_of)` returning jsonb rows (use `account_balances`).
- `acct_match_statement_line(...)`, `acct_import_statement(p_org, p_bank_account, p_rows jsonb)` (fingerprint dedupe).

## Tests (near-100% domain coverage; property tests)

Journal balance property (random lines generated balanced; any mutation of a single line breaks it), posting rule outputs for every handled event with sample payloads (assert exact lines incl. GST split and ADR-0012 treatments), reversal symmetry, period lock refusal, fiscal year close math (P&L nets into retained earnings; balance sheet balances), depreciation schedules SLM/WDV, aging buckets (0-30/31-60/61-90/90+), cash flow indirect reconciles with bank movement in a fixture, reconciliation rule precedence, Tally XML well-formed. pgTAP: isolation for every table, unbalanced journal rejected, posted journal immutable, locked period refuses post, source idempotency unique, balances read model matches lines after posting and reversal.
