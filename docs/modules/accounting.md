# accounting

Wave 1 · `@pravah/accounting` · migration `20261021011000_accounting.sql` · pgTAP `supabase/tests/accounting.sql` · ADRs 0080-0082

## Responsibilities

Full double-entry accounting a chartered accountant would trust. The module owns:

- the chart of accounts: templates per business type (retail, food, services) and custom accounts or groups under the five types; every posting rule resolves a **role** (`system_key`: `ar`, `sales`, `gst_output_cgst`, `expense_<category>`, ...) to the organisation's account;
- journals: manual entry with optional maker-checker approval, attachments, recurring templates, reversal as the only correction, gapless `JV/<fiscal year>/<n>` numbers;
- automatic posting from other modules' events through a `PostingRuleRegistry` (SPEC table, ADR-0012);
- fiscal years and calendar-month periods: lock, unlock, year-end close into retained earnings, opening balance import;
- banking: bank, UPI and petty-cash accounts, statement import (CSV now, Excel through a port), rule-based categorisation, matching, closing-balance reconciliation, transfers;
- reports: trial balance, P&L, balance sheet, indirect cash flow, general ledger, day book, sales and purchase registers, tax summary, aging, party statements, expenses by category, period comparison, budget versus actual, per branch or consolidated, every row carrying the ids to drill down to its journal and source document;
- budgets, the fixed-asset register (SLM and WDV schedules, monthly depreciation, disposal), the exchange-rate model (`TODO(later-multi-currency)`) and the Tally export port.

It does **not** compute tax (the tax module does; accounting books the breakup it receives), issue invoices or record payments (sales, purchasing and payments emit events), or own customer and vendor master data (party ids are opaque strings).

## Entities and invariants

| Entity | Key fields | Invariants |
| --- | --- | --- |
| `Account` | code, name, type, group, parent, `isSystem`, `systemKey`, normal balance, bank/cash flags, active | Code unique per organisation; one active account per role (unique index); bank and cash flags only on assets; a parent shares the child's type; code, type, role and currency never change; system accounts are never deactivated (`ACCT_SYSTEM_ACCOUNT_PROTECTED`). |
| `Journal` (aggregate) | date, narration, status, source (type, id), branch, lines, number, period, reversal links | At least two lines; each line has exactly one positive side; Σ debit = Σ credit in bigint paise; one currency; posted and reversed journals never change; a journal reverses at most once and only when posted; `(organisation, sourceType, sourceId)` is unique, which makes auto-posting idempotent. |
| `JournalLine` | account, debit/credit `Money`, branch, party (customer or vendor), tax type and rate | Party id needs a party type; tax rate is non-negative basis points. |
| `FiscalYear`, `AccountingPeriod` | label, bounds, status | Years and periods never overlap per organisation (exclusion constraints); a year has calendar-month periods; a closed year's periods stay locked; years close in order (`ACCT_PREVIOUS_YEAR_OPEN`); after a change of start month the first new year is a clipped transition year (`T` suffix when its label is taken). |
| `BankAccount` | ledger account, masked number, IFSC, UPI id, opening balance, petty-cash flag | One bank account per ledger account; the ledger account is an asset flagged bank or cash. |
| `BankStatementLine` | date, narration, debit (out) / credit (in), balance, status, match, category, party, fingerprint | Exactly one side positive; fingerprint unique per bank account (re-import is a no-op); a journal matches at most one line per bank account; status `unmatched` → `matched` / `excluded` → `unmatched`. |
| `ReconciliationRule` | pattern (contains or regex), amount ± tolerance, direction, account, party, priority | Specific bank account rules win over generic ones, then ascending priority, then age. |
| `Reconciliation` | statement date and balance, ledger balance, difference, unmatched lines, status | `balanced` only when the difference and the unmatched count are zero (checked by the database, which recomputes both). |
| `RecurringJournal` | balanced template, RRULE subset, next and last run | Runs post with source `(recurring, template:date)`; a run never posts twice. |
| `Budget` | year, account, branch, amounts per month | One per (year, account, branch); months must belong to the year; amounts non-negative. |
| `FixedAsset`, `DepreciationEntry` | cost, salvage, method, life, rate; entries per period | `depreciationSchedule` is pure and property-tested: total = cost − salvage, book value never below salvage, every paisa allocated; one entry per asset and period; recorded depreciation never exceeds cost − salvage; disposal once, optimistic on the version. |
| `AccountingSettings` | organisation facts + policy (`requireJournalApproval`, loyalty point value, version) | Point value between 0 and ₹1,000 in the ledger currency. |

## Ports (`src/domain/ports.ts`)

| Port | Adapters | Notes |
| --- | --- | --- |
| `AccountRepository` | in-memory, Supabase (RLS + `acct_initialize_chart`) | `initialize` keeps existing codes and mapped roles. |
| `JournalRepository` | in-memory, Supabase (`acct_save_draft_journal`, `acct_post_journal`, `acct_reverse_journal`) | Keyset `list` on `(journal_date desc, id desc)`; the cursor is validated before it reaches a filter. |
| `PeriodRepository` | in-memory, Supabase (`acct_ensure_period`, `acct_lock_period`, `acct_unlock_period`, `acct_close_fiscal_year`) | |
| `BankAccountRepository`, `StatementRepository` | in-memory, Supabase (`acct_create_bank_account`, `acct_import_statement`, `acct_match_statement_line`, `acct_reconcile`) | |
| `BudgetRepository`, `RecurringJournalRepository`, `FixedAssetRepository` | in-memory, Supabase (`acct_add_fixed_asset`, `acct_record_depreciation`, `acct_dispose_fixed_asset`) | |
| `ReportReadModel` | in-memory, Supabase (`acct_trial_balance`, `acct_monthly_movements`, `acct_ledger_entries`, `acct_party_entries`) | |
| `AccountingSettingsRepository` | in-memory, Supabase (`organizations` + `accounting_settings`, `acct_save_settings`) | |
| `StatementParser` | `CsvStatementParser`, `UnsupportedExcelStatementParser` (`TODO(later-excel-statements)`) | Header aliases of Indian bank exports plus an explicit column mapping from the import wizard. |
| `AccountingExportAdapter` | `TallyXmlExporter` (`TODO(later-tally-verify)`) | |
| `ExchangeRateRepository` | in-memory, Supabase | `TODO(later-multi-currency)`: model only. |

Seven contract suites (`src/infrastructure/__contracts__`) run against the in-memory adapters and ship only through the test entry `@pravah/accounting/testing` (ADR-0085 pattern). The Supabase adapters depend on the structural `AccountingClient` and are tested over `FakeSupabaseClient` plus one real `createClient(...)`; the SQL semantics are covered by pgTAP.

## Use cases and queries

| Use case | Permission · plan feature | Notes |
| --- | --- | --- |
| `InitializeChart`, `CreateAccount`, `UpdateAccount` | `ledger.post` · every plan | Custom accounts may take an `expense_<category>` role. |
| `UpdateAccountingPolicy` / `GetAccountingSettings` | `organization.manage` / `ledger.view` | Optimistic on the policy version. |
| `PostManualJournal`, `ApproveJournal`, `RejectJournal`, `ReverseJournal` | `ledger.post` · `accounting.full` | Maker-checker: a pending journal, or any manual journal while approval is required, is posted by someone other than its author (owners with `*` excepted). `idempotencyKey` becomes the source id. |
| `CreateRecurringJournal`, `RunRecurringJournals` (job) | `ledger.post` or service role · `accounting.full` | |
| `LockPeriod`, `UnlockPeriod`, `CloseFiscalYear` | `period.lock` · `accounting.full` | Emit `PeriodLocked` / `PeriodUnlocked`. |
| `ImportOpeningBalances` | `ledger.post` · `accounting.full` | Balanced against Opening Balance Equity, refused once a journal exists on or before the date. |
| `CreateBankAccount` | `bank.reconcile` · every plan | Opening balance posts in the same transaction. |
| `ImportBankStatement`, `SaveReconciliationRule`, `AutoCategorize`, `MatchStatementLine`, `Reconcile` | `bank.reconcile` · `accounting.full` | Preview then commit; suggestions never post. |
| `RecordTransfer` | `ledger.post` · `accounting.full` | |
| `SetBudget`, `AddFixedAsset`, `RunDepreciation` (job), `DisposeFixedAsset` | `ledger.post` · `accounting.advanced` | |
| `ExportToTally` | `ledger.view` · `accounting.full` | |
| Trial balance, P&L, balance sheet, cash flow, general ledger, day book, aging, party statement, expenses by category, compare periods | `ledger.view` (or platform admin) · every plan | |
| Sales / purchase register, tax summary | `ledger.view` · `accounting.full` | Voided documents are listed but excluded from totals. |
| Budget vs actual, budgets, fixed-asset register, schedule | `ledger.view` · `accounting.advanced` | |
| `GetAccountingStatus` | `ledger.view` | Accountant workspace flags: pending approvals, drafts, past periods still open, unmatched lines and last reconciliation per bank account. |

Event handlers (`accounting.on<Event>`, never plan-gated so the ledger is complete on every plan, ADR-0080): `InvoiceIssued` (Dr AR / Cr Sales at the lines' taxable value / Cr GST output per type and rate / round-off; no output tax under supplier-side reverse charge), `InvoiceVoided` (reverses the invoice and its COGS journals; retried until the invoice journal exists), `CreditNoteIssued`, `InvoicePaymentRecorded` (bank or cash by method and bank account; an unknown bank account id fails loudly), `PaymentCaptured` (gateway fee and its GST; platform billing skipped), `PaymentRefunded`, `InventoryIssued` (COGS; prize stock skipped; skipped when its invoice is already voided), `GoodsReceived` (Dr Inventory / Cr GRNI), `VendorBillRecorded` (GRNI, expense or fixed assets per line, GST input per type, reverse charge self-assessed), `VendorBillPaid`, `ExpenseRecorded`, `VoucherRedeemed` (ADR-0012: promotional expense against AR; discount-allowed treatment is already inside the invoice), `PrizeFulfilled` (promotional expense against inventory or cash), `PointsEarned` / `PointsRedeemed` / `PointsExpired` (liability model at the policy's point value), `OrganizationCreated` (chart from the business type).

## State machines

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> pending_approval: submit
  pending_approval --> draft: reject
  draft --> posted: post (acct_post)
  pending_approval --> posted: approve (another person)
  posted --> reversed: reverse (mirror journal posts)
  reversed --> [*]
```

```mermaid
stateDiagram-v2
  [*] --> open
  open --> locked: lock / year close
  locked --> open: unlock (year still open)
  state "Fiscal year" as FY {
    [*] --> fy_open
    fy_open --> fy_closed: close (earlier years closed)
  }
```

Statement lines: `unmatched` → `matched` (journal, payment or categorisation) or `excluded`; `unmatch` returns to `unmatched` and reverses a categorisation journal the line owns.

## Main flow: an invoice becomes a journal

```mermaid
sequenceDiagram
  participant S as sales_issue_invoice
  participant Q as outbox / pgmq
  participant W as event-worker
  participant H as accounting.onInvoiceIssued
  participant R as PostingRuleRegistry
  participant DB as acct_post_journal / app.acct_post
  S->>Q: append InvoiceIssued (same transaction)
  Q->>W: deliver (at least once)
  W->>H: dispatch (processed_events dedupe)
  H->>H: load chart, mapping, settings, bank accounts
  H->>R: build(event) -> draft lines
  H->>DB: ensure period, then post {source: invoice, id}
  DB->>DB: source seen? return earlier journal
  DB->>DB: insert draft + lines, check lines, share-lock period
  DB->>DB: flip to posted: JV number, balances trigger, deferred balance check
  DB->>Q: append JournalPosted
```

## Tables and RLS

| Table | Read | Direct writes (members) |
| --- | --- | --- |
| `accounts` | `ledger.view` or platform admin | insert / update with `ledger.post`; `accounts_guard` refuses system accounts and changes of code, type, role, currency |
| `accounting_settings` | members, platform admin | none: `acct_save_settings` (`organization.manage`) |
| `fiscal_years`, `accounting_periods`, `journals`, `journal_lines`, `account_balances` | `ledger.view` or platform admin | none: SQL functions only |
| `bank_accounts` | `ledger.view`, `payment.record`, `expense.manage`, `purchase.manage`, platform admin | none: `acct_create_bank_account` |
| `bank_statement_imports`, `reconciliations`, `fixed_assets`, `depreciation_entries` | `ledger.view` or platform admin | none |
| `bank_statement_lines` | `ledger.view` or platform admin | update with `bank.reconcile`, limited by `bank_statement_lines_guard` to the category suggestion |
| `reconciliation_rules` | `ledger.view` or platform admin | insert / update with `bank.reconcile` (`reconciliation_rules_guard`: same-organisation account and bank account) |
| `recurring_journals`, `budgets` | `ledger.view` or platform admin | insert / update with `ledger.post` (`budgets_guard`, `recurring_journals_guard`) |
| `exchange_rates` | every signed-in user (market data) | platform admins |

Nothing is deleted through the API and anon has no grant on any table. Integrity triggers (all `security definer`): `journal_lines_balanced` / `journals_balanced` (deferred constraint triggers), `journals_immutable`, `journal_lines_immutable` (also refuses new lines on a posted journal), `journals_refuse_locked_period` (the closing journal of `acct_close_fiscal_year` is the one posting allowed into a locked final month), `journals_apply_balances` (materialises `account_balances` per account, period, branch and closing flag when a journal posts). The report functions read whole periods from `account_balances` and partial periods from the lines.

All 22 `public.acct_*` functions are `security definer` with `search_path = public`, check `app.has_permission` through `app.acct_require_permission` / `acct_require_view` / `acct_require_any`, and are revoked from `public, anon, authenticated` then granted to `authenticated` (end users, permission checked inside) and `service_role` (worker, jobs). Members may post through `acct_post_journal` only `manual`, `recurring`, `transfer` and `opening_balance` journals; reversals, closing, statement categorisation, depreciation and asset journals are built inside their own functions.

## Events

Published (`packages/events/src/catalog/accounting.ts`): `JournalPosted` (every posting, with the request correlation and causation ids), `PeriodLocked`, `PeriodUnlocked`. Consumed: the handlers listed above.

## Extension points

- A new business event becomes a ledger entry by registering one rule in `defaultPostingRules()`; `autoPostingHandlers` subscribes to every registered name.
- A new chart template is one entry in `chart-templates.ts`; a new statement format is a `StatementParser`; a new export target is an `AccountingExportAdapter`.
- Purchasing expense categories map to accounts by role: a custom account with `systemKey: expense_<category>`.

## Open items

- `TODO(later-multi-currency)`: exchange rates and realised / unrealised gain accounts are modelled; journals stay single-currency.
- `TODO(later-tally-verify)`: verify the Tally XML against a live import.
- `TODO(later-excel-statements)`: an `.xlsx` statement parser behind `StatementParser`.
- `TODO(later-stock-return-cogs)`: credit-note returns do not reverse COGS until inventory emits the returned cost.
- Purchase price variance between a goods receipt and its bill stays in GRNI; concurrency of postings is serialised by period share-locks and the document-sequence row lock, not load-tested here.
