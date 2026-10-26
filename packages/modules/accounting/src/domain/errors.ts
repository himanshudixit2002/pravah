import { defineError } from '@pravah/kernel';

/**
 * Accounting errors with stable codes. SQL functions raise `'<CODE>: message'` with the same codes,
 * so the Supabase adapters map database failures onto these factories (`mapSupabaseError`).
 */
export const AccountingErrors = {
  AccountNotFound: defineError('ACCT_ACCOUNT_NOT_FOUND', 'That ledger account does not exist'),
  AccountCodeExists: defineError(
    'ACCT_ACCOUNT_CODE_EXISTS',
    'An account with that code already exists',
  ),
  AccountInactive: defineError('ACCT_ACCOUNT_INACTIVE', 'That ledger account is inactive'),
  InvalidAccount: defineError('ACCT_INVALID_ACCOUNT', 'The account definition is invalid'),
  MappingMissing: defineError(
    'ACCT_MAPPING_MISSING',
    'The chart of accounts has no account for this system role; initialise the chart first',
  ),
  ChartTemplateUnknown: defineError('ACCT_CHART_TEMPLATE_UNKNOWN', 'Unknown chart template'),
  JournalNotFound: defineError('ACCT_JOURNAL_NOT_FOUND', 'Journal not found'),
  JournalUnbalanced: defineError('ACCT_JOURNAL_UNBALANCED', 'Debits must equal credits'),
  JournalTooFewLines: defineError(
    'ACCT_JOURNAL_TOO_FEW_LINES',
    'A journal needs at least two lines',
  ),
  JournalLineInvalid: defineError(
    'ACCT_JOURNAL_LINE_INVALID',
    'Each line carries exactly one positive debit or credit',
  ),
  JournalImmutable: defineError(
    'ACCT_JOURNAL_IMMUTABLE',
    'Posted journals never change; post a reversal instead',
  ),
  JournalAlreadyReversed: defineError(
    'ACCT_JOURNAL_ALREADY_REVERSED',
    'This journal was already reversed',
  ),
  SourceUnbalanced: defineError(
    'ACCT_SOURCE_UNBALANCED',
    'The source document totals do not add up; nothing was posted',
  ),
  PeriodNotFound: defineError('ACCT_PERIOD_NOT_FOUND', 'Accounting period not found'),
  PeriodLocked: defineError('ACCT_PERIOD_LOCKED', 'This accounting period is locked'),
  FiscalYearNotFound: defineError('ACCT_FISCAL_YEAR_NOT_FOUND', 'Fiscal year not found'),
  FiscalYearClosed: defineError('ACCT_FISCAL_YEAR_CLOSED', 'This fiscal year is already closed'),
  FiscalYearOverlap: defineError(
    'ACCT_FISCAL_YEAR_OVERLAP',
    'Fiscal years and periods must not overlap',
  ),
  BankAccountNotFound: defineError('ACCT_BANK_ACCOUNT_NOT_FOUND', 'Bank account not found'),
  StatementParseFailed: defineError(
    'ACCT_STATEMENT_PARSE_FAILED',
    'The statement file could not be read',
  ),
  StatementFormatUnsupported: defineError(
    'ACCT_STATEMENT_FORMAT_UNSUPPORTED',
    'That statement format is not supported yet',
  ),
  StatementLineNotFound: defineError('ACCT_STATEMENT_LINE_NOT_FOUND', 'Statement line not found'),
  StatementLineAlreadyMatched: defineError(
    'ACCT_STATEMENT_LINE_ALREADY_MATCHED',
    'This statement line is already matched; unmatch it first',
  ),
  ReconciliationRuleInvalid: defineError(
    'ACCT_RULE_INVALID',
    'The reconciliation rule pattern is invalid',
  ),
  RecurringJournalNotFound: defineError('ACCT_RECURRING_NOT_FOUND', 'Recurring journal not found'),
  ScheduleInvalid: defineError('ACCT_SCHEDULE_INVALID', 'The recurrence schedule is invalid'),
  BudgetInvalid: defineError('ACCT_BUDGET_INVALID', 'The budget is invalid'),
  FixedAssetNotFound: defineError('ACCT_FIXED_ASSET_NOT_FOUND', 'Fixed asset not found'),
  FixedAssetInvalid: defineError(
    'ACCT_FIXED_ASSET_INVALID',
    'The fixed asset definition is invalid',
  ),
  DepreciationAlreadyRun: defineError(
    'ACCT_DEPRECIATION_ALREADY_RUN',
    'Depreciation for this period was already recorded',
  ),
  ExportFailed: defineError('ACCT_EXPORT_FAILED', 'The export could not be produced'),
  ReconciliationNotFound: defineError('ACCT_RECONCILIATION_NOT_FOUND', 'Reconciliation not found'),
  TransferInvalid: defineError(
    'ACCT_TRANSFER_INVALID',
    'A transfer needs two different bank or cash accounts and a positive amount',
  ),
  OpeningBalanceInvalid: defineError(
    'ACCT_OPENING_BALANCE_INVALID',
    'Opening balances must be dated before the first posted journal and name existing accounts',
  ),
  PostingRuleMissing: defineError(
    'ACCT_POSTING_RULE_MISSING',
    'No posting rule is registered for this event',
  ),
  ApprovalRequired: defineError(
    'ACCT_APPROVAL_REQUIRED',
    'This organisation requires manual journals to be approved before posting',
  ),
  CurrencyMismatch: defineError(
    'ACCT_CURRENCY_MISMATCH',
    'All lines of a journal share one currency',
  ),
  ClosingIncomplete: defineError(
    'ACCT_CLOSING_INCOMPLETE',
    'Income and expense accounts must net to zero when a fiscal year closes',
  ),
  StatementMatchInvalid: defineError(
    'ACCT_STATEMENT_MATCH_INVALID',
    'That journal does not move the bank account of this statement line',
  ),
  FixedAssetDisposed: defineError(
    'ACCT_FIXED_ASSET_DISPOSED',
    'This fixed asset was already disposed of',
  ),
  SystemAccountProtected: defineError(
    'ACCT_SYSTEM_ACCOUNT_PROTECTED',
    'System accounts keep their role: they cannot be deactivated or moved to another type',
  ),
  InvalidSettings: defineError('ACCT_SETTINGS_INVALID', 'The accounting settings are invalid'),
  PreviousYearOpen: defineError(
    'ACCT_PREVIOUS_YEAR_OPEN',
    'Close the earlier fiscal years first, so each year closes into retained earnings once',
  ),
} as const;

export type AccountingErrorCode = (typeof AccountingErrors)[keyof typeof AccountingErrors]['code'];

/** Every code a SQL function may raise, for the adapter's `CODE: message` parser. */
export const ACCOUNTING_ERROR_CODES: readonly AccountingErrorCode[] = Object.values(
  AccountingErrors,
).map((factory) => factory.code);
