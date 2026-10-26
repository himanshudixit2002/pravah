import {
  type AsyncResult,
  type BranchId,
  type OrganizationId,
  type Page,
  type PageRequest,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { type Account, type ValidatedNewAccount } from './account';
import { type IsoDate } from './dates';
import { type ExchangeRate } from './exchange-rate';
import { type AccountId, type FiscalYearId, type JournalId, type PeriodId } from './ids';
import { type Journal } from './journal';
import { type JournalStatus } from './journal-status';
import { type AccountingPeriod, type FiscalYear, type FiscalYearBounds } from './period';
import { type RecurringJournal } from './recurring';
import { type AccountingPolicy, type AccountingSettings } from './settings';

/** A validated account definition with its id assigned by the use case. */
export type NewAccountRecord = ValidatedNewAccount & { readonly id: AccountId };

export interface AccountRepository {
  findById(organizationId: OrganizationId, id: AccountId): AsyncResult<Account | null>;
  findByCode(organizationId: OrganizationId, code: string): AsyncResult<Account | null>;
  list(
    organizationId: OrganizationId,
    options?: { readonly includeInactive?: boolean },
  ): AsyncResult<readonly Account[]>;
  create(record: NewAccountRecord): AsyncResult<Account>;
  /** Inserts the accounts whose code is missing; existing codes are untouched. Idempotent. */
  initialize(
    organizationId: OrganizationId,
    records: readonly NewAccountRecord[],
  ): AsyncResult<{ readonly created: number; readonly accounts: readonly Account[] }>;
  /** Optimistic update of the editable columns (name, group, parent, active flag). */
  save(account: Account): AsyncResult<Account>;
}

export interface JournalFilter {
  readonly status?: JournalStatus | undefined;
  readonly from?: IsoDate | undefined;
  readonly to?: IsoDate | undefined;
  readonly sourceType?: string | undefined;
  readonly branchId?: BranchId | undefined;
}

/**
 * How a journal is posted: into the open period its date falls in (the database re-checks it), by
 * whom, and which request or event it belongs to (carried onto the `JournalPosted` envelope).
 */
export interface PostJournalOptions {
  readonly periodId: PeriodId;
  readonly fiscalYearLabel: string;
  readonly by: UserId | null;
  readonly at: Date;
  readonly correlationId: string | null;
  readonly causationId: string | null;
}

export interface JournalRepository {
  findById(organizationId: OrganizationId, id: JournalId): AsyncResult<Journal | null>;
  findBySource(
    organizationId: OrganizationId,
    sourceType: string,
    sourceId: string,
  ): AsyncResult<Journal | null>;
  list(
    organizationId: OrganizationId,
    filter: JournalFilter,
    page: PageRequest,
  ): AsyncResult<Page<Journal>>;
  /** Inserts or updates a draft / pending journal (never a posted one). */
  saveDraft(journal: Journal): AsyncResult<Journal>;
  /**
   * Posts a journal atomically: number, period, balances, `JournalPosted`. A journal with the same
   * (sourceType, sourceId) that already exists is returned unchanged, which makes auto-posting idempotent.
   */
  post(journal: Journal, options: PostJournalOptions): AsyncResult<Journal>;
  /**
   * Posts the mirror journal and marks the original reversed, in one transaction. A journal that is
   * not posted, or already reversed, is refused; the database builds the mirror lines itself.
   */
  reverse(
    command: ReverseJournalCommand,
  ): AsyncResult<{ readonly original: Journal; readonly reversal: Journal }>;
}

export interface ReverseJournalCommand {
  readonly original: Journal;
  /** The mirror built by `Journal.reversal`; its id and date are kept by every adapter. */
  readonly reversal: Journal;
  /** Why the journal is reversed; the narration reads `Reversal of <number>: <reason>`. */
  readonly reason: string;
  readonly posting: PostJournalOptions;
}

export interface CloseFiscalYearCommand {
  readonly fiscalYear: FiscalYear;
  /** A draft closing journal dated on the last day of the year (null when nothing to close). */
  readonly closingJournal: Journal | null;
  readonly closingPeriodId: PeriodId;
  readonly nextYear: FiscalYearBounds;
  readonly by: UserId | null;
  readonly at: Date;
  readonly correlationId: string | null;
}

export interface PeriodChangeOptions {
  readonly by: UserId;
  readonly at: Date;
  readonly correlationId: string | null;
}

export interface PeriodRepository {
  findFiscalYear(organizationId: OrganizationId, id: FiscalYearId): AsyncResult<FiscalYear | null>;
  listFiscalYears(organizationId: OrganizationId): AsyncResult<readonly FiscalYear[]>;
  findPeriod(organizationId: OrganizationId, id: PeriodId): AsyncResult<AccountingPeriod | null>;
  listPeriods(
    organizationId: OrganizationId,
    fiscalYearId?: FiscalYearId,
  ): AsyncResult<readonly AccountingPeriod[]>;
  /** Finds, or creates with monthly periods, the fiscal year containing `date`. */
  ensurePeriodFor(
    organizationId: OrganizationId,
    date: IsoDate,
    fiscalYearStartMonth: number,
  ): AsyncResult<{ readonly fiscalYear: FiscalYear; readonly period: AccountingPeriod }>;
  /** Locks the period (optimistic on its version) and appends `PeriodLocked`. */
  lock(period: AccountingPeriod, options: PeriodChangeOptions): AsyncResult<AccountingPeriod>;
  /** Reopens the period (refused once its fiscal year is closed) and appends `PeriodUnlocked`. */
  unlock(period: AccountingPeriod, options: PeriodChangeOptions): AsyncResult<AccountingPeriod>;
  /**
   * Posts the closing journal, verifies the P&L nets to zero, locks every period, closes the year
   * and opens the next one, in one transaction.
   */
  closeFiscalYear(input: CloseFiscalYearCommand): AsyncResult<{
    readonly fiscalYear: FiscalYear;
    readonly closingJournal: Journal | null;
    readonly nextFiscalYear: FiscalYear;
  }>;
}

export interface RecurringJournalRepository {
  findById(
    organizationId: OrganizationId,
    id: RecurringJournal['id'],
  ): AsyncResult<RecurringJournal | null>;
  list(organizationId: OrganizationId): AsyncResult<readonly RecurringJournal[]>;
  /** Active templates whose `nextRunAt` is on or before `asOf`, across every organisation (worker). */
  listDue(asOf: IsoDate): AsyncResult<readonly RecurringJournal[]>;
  create(recurring: RecurringJournal): AsyncResult<RecurringJournal>;
  save(recurring: RecurringJournal): AsyncResult<RecurringJournal>;
}

/**
 * Organisation facts (calendar, currency, zone, business type) plus the accounting policy this module
 * owns. `savePolicy` is optimistic on `policyVersion` (0 before the first save).
 */
export interface AccountingSettingsRepository {
  get(organizationId: OrganizationId): AsyncResult<AccountingSettings>;
  savePolicy(
    organizationId: OrganizationId,
    policy: AccountingPolicy,
    expectedVersion: number,
  ): AsyncResult<AccountingSettings>;
}

/**
 * TODO(later-multi-currency): exchange rates feed journal line conversion and the realised /
 * unrealised gain accounts; only the model and this port exist today.
 */
export interface ExchangeRateRepository {
  latest(base: string, quote: string, asOf: IsoDate): AsyncResult<ExchangeRate | null>;
  save(rate: ExchangeRate): AsyncResult<ExchangeRate>;
}

export interface ExportRequest {
  readonly organizationId: OrganizationId;
  readonly organizationName: string;
  readonly accounts: readonly Account[];
  readonly journals: readonly Journal[];
  readonly from: IsoDate;
  readonly to: IsoDate;
}

export interface ExportedFile {
  readonly format: string;
  readonly fileName: string;
  readonly mediaType: string;
  readonly content: string;
  readonly journalCount: number;
}

/** Adapter per target package (Tally now; others register the same port). */
export interface AccountingExportAdapter {
  readonly format: string;
  export(request: ExportRequest): Result<ExportedFile>;
}
