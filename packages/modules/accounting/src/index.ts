/**
 * @pravah/accounting public API. Other modules import only from this file.
 * Chart of accounts, double-entry ledger, auto-posting handlers, periods, banking, fixed assets, reports.
 */
export const MODULE_NAME = 'accounting' as const;

// Domain
export {
  AccountingErrors,
  ACCOUNTING_ERROR_CODES,
  type AccountingErrorCode,
} from './domain/errors';
export * from './domain/ids';
export {
  ACCOUNT_CODE_PATTERN,
  ACCOUNT_TYPES,
  NORMAL_BALANCES,
  SYSTEM_ACCOUNT_KEYS,
  isSystemAccountKey,
  normalBalanceFor,
  validateNewAccount,
  type Account,
  type AccountType,
  type NewAccount,
  type NormalBalance,
  type SystemAccountKey,
  type ValidatedNewAccount,
} from './domain/account';
export {
  AccountMapping,
  REQUIRED_MAPPING_KEYS,
  TAX_TYPES,
  type TaxType,
} from './domain/account-mapping';
export {
  CHART_TEMPLATE_KEYS,
  accountFromRecord,
  chartTemplate,
  chartTemplates,
  instantiateTemplate,
  isChartTemplateKey,
  templateKeyForBusinessType,
  type ChartTemplate,
  type ChartTemplateAccount,
  type ChartTemplateKey,
  type TemplateAccountRecord,
} from './domain/chart-templates';
export { DEFAULT_ACCOUNTING_SETTINGS, type AccountingSettings } from './domain/settings';
export * from './domain/dates';
export {
  JOURNAL_EVENTS,
  JOURNAL_STATUSES,
  JOURNAL_TRANSITIONS,
  canTransitionJournal,
  transitionJournal,
  type JournalEvent,
  type JournalStatus,
} from './domain/journal-status';
export {
  PARTY_TYPES,
  compactLines,
  credit,
  debit,
  isBalanced,
  mirrorLine,
  sumCredits,
  sumDebits,
  validateJournalLines,
  type JournalLine,
  type JournalLineInput,
  type LineExtras,
  type PartyType,
} from './domain/journal-line';
export {
  JOURNAL_SOURCE_TYPES,
  Journal,
  type JournalProps,
  type NewJournalInput,
} from './domain/journal';
export {
  FISCAL_YEAR_STATUSES,
  PERIOD_STATUSES,
  fiscalYearBounds,
  monthlyPeriods,
  nextFiscalYearBounds,
  periodContaining,
  periodsOverlapping,
  transitionFiscalYear,
  transitionPeriod,
  type AccountingPeriod,
  type FiscalYear,
  type FiscalYearBounds,
  type FiscalYearStatus,
  type PeriodStatus,
} from './domain/period';
export * from './domain/bank';
export {
  parseStatementAmount,
  parseStatementCsv,
  parseStatementDate,
  splitCsvLine,
} from './domain/statement-csv';
export * from './domain/recurring';
export {
  MONTH_KEY_PATTERN,
  budgetTotal,
  validateBudgetAmounts,
  type Budget,
  type MonthKey,
} from './domain/budget';
export * from './domain/fixed-asset';
export { buildOpeningBalanceLines, type OpeningBalanceEntry } from './domain/opening-balance';
export { closingEntries, type ClosingEntries } from './domain/fiscal-close';
export {
  EXCHANGE_RATE_PATTERN,
  isValidExchangeRate,
  type ExchangeRate,
} from './domain/exchange-rate';
export * from './domain/reports';
export * from './domain/posting-rules';
export * from './domain/ports';

// Contracts
export * from './contracts';

// Application
export { type AccountingDeps } from './application/deps';
export {
  createAccountingModule,
  type AccountingModule,
  type AccountingModuleOptions,
} from './application/module';
export { PERMISSIONS, requireView } from './application/access';
export { journalPostedEvent, periodLockedEvent } from './application/events';
export {
  postJournal,
  resolveOpenPeriod,
  type PostingActor,
  type ResolvedPeriod,
} from './application/posting';
export { loadLedgerContext, type LedgerContext } from './application/ledger-context';
export { InitializeChartUseCase, initializeChart } from './application/initialize-chart';
export { CreateAccountUseCase } from './application/create-account';
export { PostManualJournalUseCase } from './application/post-manual-journal';
export { ApproveJournalUseCase } from './application/approve-journal';
export { ReverseJournalUseCase, reverseJournal } from './application/reverse-journal';
export { CreateRecurringJournalUseCase } from './application/create-recurring-journal';
export { RunRecurringJournalsUseCase } from './application/run-recurring-journals';
export { LockPeriodUseCase, UnlockPeriodUseCase } from './application/lock-period';
export { CloseFiscalYearUseCase } from './application/close-fiscal-year';
export { ImportOpeningBalancesUseCase } from './application/import-opening-balances';
export { CreateBankAccountUseCase } from './application/create-bank-account';
export { ImportBankStatementUseCase } from './application/import-bank-statement';
export { AutoCategorizeUseCase } from './application/auto-categorize';
export { SaveReconciliationRuleUseCase } from './application/save-reconciliation-rule';
export { MatchStatementLineUseCase } from './application/match-statement-line';
export { ReconcileUseCase } from './application/reconcile';
export { RecordTransferUseCase } from './application/record-transfer';
export { SetBudgetUseCase } from './application/set-budget';
export { AddFixedAssetUseCase, FIXED_ASSET_SOURCE_TYPE } from './application/add-fixed-asset';
export { RunDepreciationUseCase } from './application/run-depreciation';
export { ExportToTallyUseCase } from './application/export-to-tally';
export { ListAccountsQuery } from './application/queries/list-accounts';
export { GetJournalQuery, ListJournalsQuery } from './application/queries/get-journal';
export {
  EnsurePeriodQuery,
  ListFiscalYearsQuery,
  ListPeriodsQuery,
} from './application/queries/list-periods';
export {
  ListBankAccountsQuery,
  ListReconciliationRulesQuery,
  ListReconciliationsQuery,
  ListStatementLinesQuery,
} from './application/queries/list-banking';
export {
  GetDepreciationScheduleQuery,
  ListFixedAssetsQuery,
} from './application/queries/list-assets';
export { ListBudgetsQuery, ListRecurringJournalsQuery } from './application/queries/list-misc';
export { GetTrialBalanceQuery } from './application/queries/get-trial-balance';
export { GetProfitAndLossQuery } from './application/queries/get-profit-and-loss';
export { GetBalanceSheetQuery } from './application/queries/get-balance-sheet';
export { GetCashFlowQuery } from './application/queries/get-cash-flow';
export { GetGeneralLedgerQuery } from './application/queries/get-general-ledger';
export { GetDayBookQuery } from './application/queries/get-day-book';
export {
  GetPurchaseRegisterQuery,
  GetSalesRegisterQuery,
} from './application/queries/get-registers';
export { GetAgingQuery } from './application/queries/get-aging';
export { GetPartyStatementQuery } from './application/queries/get-party-statement';
export { GetExpensesByCategoryQuery } from './application/queries/get-expenses-by-category';
export { ComparePeriodsQuery } from './application/queries/compare-periods';
export { GetBudgetVsActualQuery } from './application/queries/get-budget-vs-actual';
export {
  autoPostingHandlers,
  handlerNameFor,
  postFromEvent,
} from './application/handlers/auto-post';
export { invoiceVoidedHandler } from './application/handlers/invoice-voided';
export { organizationCreatedHandler } from './application/handlers/organization-created';
export * from './application/dto';

// Infrastructure
export * from './infrastructure/in-memory';
export * from './infrastructure/supabase';
export {
  TALLY_XML_FORMAT,
  TallyXmlExporter,
  escapeXml,
  tallyDate,
} from './infrastructure/export/tally-xml-exporter';
export {
  CsvStatementParser,
  UnsupportedExcelStatementParser,
} from './infrastructure/statement-parsers/csv-statement-parser';
export {
  createInMemoryAccounting,
  createSupabaseAccounting,
  createSupabaseAccountingDeps,
  type InMemoryAccounting,
  type InMemoryAccountingOptions,
  type SupabaseAccountingOptions,
} from './infrastructure/factories';
export {
  TEST_ACCOUNTANT,
  TEST_BRANCH,
  TEST_ORG,
  TEST_OWNER,
  accountIdOf,
  createAccountingTestKit,
  day,
  type AccountingTestKit,
} from './infrastructure/test-kit';
export {
  accountRepositoryContract,
  type AccountRepositoryFixture,
} from './infrastructure/__contracts__/account-repository.contract';
export {
  journalRepositoryContract,
  type JournalRepositoryFixture,
} from './infrastructure/__contracts__/journal-repository.contract';
export {
  periodRepositoryContract,
  type PeriodRepositoryFixture,
} from './infrastructure/__contracts__/period-repository.contract';
export {
  statementRepositoryContract,
  type StatementRepositoryFixture,
} from './infrastructure/__contracts__/statement-repository.contract';
export {
  reportReadModelContract,
  type ReportReadModelFixture,
} from './infrastructure/__contracts__/report-read-model.contract';
