import {
  CommonErrors,
  err,
  ok,
  type Clock,
  type IdGenerator,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { type Account } from '../../domain/account';
import {
  type BankAccount,
  type BankStatementLine,
  type Reconciliation,
  type StatementImport,
} from '../../domain/bank';
import { type Budget } from '../../domain/budget';
import { isWithin, type IsoDate } from '../../domain/dates';
import { AccountingErrors } from '../../domain/errors';
import { type ExchangeRate } from '../../domain/exchange-rate';
import { type DepreciationEntry, type FixedAsset } from '../../domain/fixed-asset';
import {
  type AccountId,
  type BankAccountId,
  type BudgetId,
  type DepreciationEntryId,
  type FiscalYearId,
  type FixedAssetId,
  type JournalId,
  type PeriodId,
  type ReconciliationId,
  type ReconciliationRuleId,
  type RecurringJournalId,
  type StatementImportId,
  type StatementLineId,
} from '../../domain/ids';
import { Journal, type JournalProps } from '../../domain/journal';
import {
  fiscalYearBoundsAround,
  monthlyPeriods,
  periodContaining,
  type AccountingPeriod,
  type FiscalYear,
  type FiscalYearBounds,
} from '../../domain/period';
import { type PostJournalOptions } from '../../domain/ports';
import { type ReconciliationRule } from '../../domain/reconciliation-rule';
import { type RecurringJournal } from '../../domain/recurring';
import { DEFAULT_ACCOUNTING_SETTINGS, type AccountingSettings } from '../../domain/settings';

export interface PostOptions {
  /** Fiscal-year closing entries are the one posting allowed into a locked final period. */
  readonly allowLockedPeriod?: boolean;
}

/**
 * One shared store for all in-memory repositories, mirroring the tables. Sharing it lets the
 * adapters reproduce what the SQL functions do in one transaction: numbering, period checks,
 * source idempotency, reversal marking, statement matching that posts a journal.
 */
export class InMemoryAccountingDatabase {
  readonly accounts = new Map<AccountId, Account>();
  readonly journals = new Map<JournalId, JournalProps>();
  readonly fiscalYears = new Map<FiscalYearId, FiscalYear>();
  readonly periods = new Map<PeriodId, AccountingPeriod>();
  readonly bankAccounts = new Map<BankAccountId, BankAccount>();
  readonly statementImports = new Map<StatementImportId, StatementImport>();
  readonly statementLines = new Map<StatementLineId, BankStatementLine>();
  readonly rules = new Map<ReconciliationRuleId, ReconciliationRule>();
  readonly reconciliations = new Map<ReconciliationId, Reconciliation>();
  readonly budgets = new Map<BudgetId, Budget>();
  readonly fixedAssets = new Map<FixedAssetId, FixedAsset>();
  readonly depreciationEntries = new Map<DepreciationEntryId, DepreciationEntry>();
  readonly recurring = new Map<RecurringJournalId, RecurringJournal>();
  readonly exchangeRates: ExchangeRate[] = [];
  readonly settings = new Map<OrganizationId, AccountingSettings>();
  /** `JV` document counters per (organization, fiscal year label), like `app.next_document_number`. */
  private readonly sequences = new Map<string, number>();

  constructor(
    readonly ids: IdGenerator,
    readonly clock: Clock,
  ) {}

  settingsOf(organizationId: OrganizationId): AccountingSettings {
    return this.settings.get(organizationId) ?? DEFAULT_ACCOUNTING_SETTINGS;
  }

  nextJournalNumber(organizationId: OrganizationId, fiscalYearLabel: string): string {
    const key = `${organizationId}|${fiscalYearLabel}`;
    const next = (this.sequences.get(key) ?? 0) + 1;
    this.sequences.set(key, next);
    return `JV/${fiscalYearLabel}/${next.toString().padStart(4, '0')}`;
  }

  journalsOf(organizationId: OrganizationId): JournalProps[] {
    return [...this.journals.values()].filter((j) => j.organizationId === organizationId);
  }

  postedJournalsOf(organizationId: OrganizationId): JournalProps[] {
    return this.journalsOf(organizationId).filter(
      (j) => j.status === 'posted' || j.status === 'reversed',
    );
  }

  findBySource(
    organizationId: OrganizationId,
    sourceType: string,
    sourceId: string,
  ): JournalProps | null {
    return (
      this.journalsOf(organizationId).find(
        (j) => j.sourceType === sourceType && j.sourceId === sourceId,
      ) ?? null
    );
  }

  yearsOf(organizationId: OrganizationId): FiscalYear[] {
    return [...this.fiscalYears.values()].filter((fy) => fy.organizationId === organizationId);
  }

  /** Finds, or creates with monthly periods, the fiscal year containing `date`. */
  ensurePeriod(
    organizationId: OrganizationId,
    date: IsoDate,
    startMonth: number,
  ): { fiscalYear: FiscalYear; period: AccountingPeriod } {
    const years = this.yearsOf(organizationId);
    const existing = years.find((fy) => isWithin(date, fy.startDate, fy.endDate));
    const fiscalYear =
      existing ??
      this.createFiscalYear(organizationId, fiscalYearBoundsAround(date, startMonth, years));
    const periods = [...this.periods.values()].filter((p) => p.fiscalYearId === fiscalYear.id);
    const period = periodContaining(periods, date);
    // A year always has periods covering every one of its days; anything else is a corrupt store.
    if (!period) throw new Error(`fiscal year ${fiscalYear.label} has no period for ${date}`);
    return { fiscalYear, period };
  }

  /** Creates a year with its calendar-month periods; a year already covering its start is reused. */
  createFiscalYear(organizationId: OrganizationId, bounds: FiscalYearBounds): FiscalYear {
    const existing = this.yearsOf(organizationId).find((fy) =>
      isWithin(bounds.startDate, fy.startDate, fy.endDate),
    );
    if (existing) return existing;
    const fiscalYear: FiscalYear = {
      id: this.ids.next<'FiscalYearId'>(),
      organizationId,
      label: bounds.label,
      startDate: bounds.startDate,
      endDate: bounds.endDate,
      status: 'open',
      closedAt: null,
      closingJournalId: null,
      version: 1,
    };
    this.fiscalYears.set(fiscalYear.id, fiscalYear);
    for (const month of monthlyPeriods(bounds)) {
      const period: AccountingPeriod = {
        id: this.ids.next<'PeriodId'>(),
        organizationId,
        fiscalYearId: fiscalYear.id,
        startDate: month.start,
        endDate: month.end,
        status: 'open',
        lockedBy: null,
        lockedAt: null,
        version: 1,
      };
      this.periods.set(period.id, period);
    }
    return fiscalYear;
  }

  /**
   * What `acct_post_journal` does: source idempotency, account and period checks, numbering, and
   * the status flip. Returns the stored (possibly earlier) journal.
   */
  postJournal(
    journal: Journal,
    options: PostJournalOptions,
    postOptions: PostOptions = {},
  ): Result<Journal> {
    const p = journal.snapshot();
    if (p.sourceType !== null && p.sourceId !== null) {
      const earlier = this.findBySource(p.organizationId, p.sourceType, p.sourceId);
      if (earlier !== null && earlier.id !== p.id) {
        if (earlier.status === 'posted' || earlier.status === 'reversed')
          return ok(Journal.rehydrate(earlier));
        return err(CommonErrors.DuplicateRequest({ reason: 'source already has a draft' }));
      }
    }
    const stored = this.journals.get(p.id);
    if (stored && (stored.status === 'posted' || stored.status === 'reversed'))
      return ok(Journal.rehydrate(stored));
    const checked = this.checkPostable(p, options, postOptions);
    if (!checked.ok) return checked;
    const working = Journal.rehydrate(stored ?? p);
    const moved = working.post({
      number: this.nextJournalNumber(p.organizationId, checked.value.label),
      periodId: options.periodId,
      at: options.at,
      by: options.by,
    });
    if (!moved.ok) return moved;
    this.journals.set(p.id, working.snapshot());
    return ok(working);
  }

  private checkPostable(
    p: JournalProps,
    options: PostJournalOptions,
    postOptions: PostOptions,
  ): Result<FiscalYear> {
    if (p.lines.length < 2)
      return err(AccountingErrors.JournalTooFewLines({ count: p.lines.length }));
    for (const line of p.lines) {
      const account = this.accounts.get(line.accountId);
      if (account?.organizationId !== p.organizationId)
        return err(AccountingErrors.AccountNotFound({ accountId: line.accountId }));
      if (!account.isActive)
        return err(AccountingErrors.AccountInactive({ accountId: line.accountId }));
    }
    const debit = p.lines.reduce((sum, l) => sum + l.debit.amount, 0n);
    const credit = p.lines.reduce((sum, l) => sum + l.credit.amount, 0n);
    if (debit !== credit)
      return err(AccountingErrors.JournalUnbalanced({ debit: `${debit}`, credit: `${credit}` }));
    const period = this.periods.get(options.periodId);
    if (period?.organizationId !== p.organizationId)
      return err(AccountingErrors.PeriodNotFound({ periodId: options.periodId }));
    if (!isWithin(p.journalDate, period.startDate, period.endDate))
      return err(
        AccountingErrors.PeriodNotFound({ periodId: options.periodId, date: p.journalDate }),
      );
    if (period.status === 'locked' && !(postOptions.allowLockedPeriod ?? false))
      return err(AccountingErrors.PeriodLocked({ periodId: period.id }));
    const fiscalYear = this.fiscalYears.get(period.fiscalYearId);
    if (!fiscalYear)
      return err(AccountingErrors.FiscalYearNotFound({ fiscalYearId: period.fiscalYearId }));
    if (fiscalYear.status === 'closed')
      return err(AccountingErrors.FiscalYearClosed({ fiscalYearId: period.fiscalYearId }));
    return ok(fiscalYear);
  }

  /** Inserts or updates a draft; an update must carry the stored version plus one (the domain bump). */
  saveDraft(journal: Journal): Result<Journal> {
    const p = journal.snapshot();
    const stored = this.journals.get(p.id);
    if (stored && (stored.status === 'posted' || stored.status === 'reversed'))
      return err(AccountingErrors.JournalImmutable({ journalId: p.id }));
    if (stored && stored.version !== p.version - 1)
      return err(
        CommonErrors.Conflict({
          record: 'journal',
          actual: stored.version,
          expected: p.version - 1,
        }),
      );
    if (!stored && p.sourceType !== null && p.sourceId !== null) {
      const earlier = this.findBySource(p.organizationId, p.sourceType, p.sourceId);
      if (earlier !== null)
        return err(CommonErrors.DuplicateRequest({ reason: 'source already used' }));
    }
    const lines = this.checkAccounts(p);
    if (!lines.ok) return lines;
    this.journals.set(p.id, p);
    return ok(journal);
  }

  private checkAccounts(p: JournalProps): Result<void> {
    for (const line of p.lines) {
      const account = this.accounts.get(line.accountId);
      if (account?.organizationId !== p.organizationId)
        return err(AccountingErrors.AccountNotFound({ accountId: line.accountId }));
    }
    return ok();
  }

  /** What `acct_reverse_journal` does: refuse anything but a posted journal, post the mirror, mark. */
  reverse(
    original: Journal,
    reversal: Journal,
    options: PostJournalOptions,
  ): Result<{ original: Journal; reversal: Journal }> {
    const stored = this.journals.get(original.id);
    if (stored?.organizationId !== original.organizationId)
      return err(AccountingErrors.JournalNotFound({ journalId: original.id }));
    if (stored.status === 'reversed' || stored.reversedByJournalId !== null)
      return err(AccountingErrors.JournalAlreadyReversed({ journalId: original.id }));
    if (stored.status !== 'posted')
      return err(
        AccountingErrors.JournalImmutable({ journalId: original.id, status: stored.status }),
      );
    const posted = this.postJournal(reversal, options);
    if (!posted.ok) return posted;
    const marked = Journal.rehydrate(stored);
    const moved = marked.markReversed(posted.value.id, options.at);
    if (!moved.ok) return moved;
    this.journals.set(marked.id, marked.snapshot());
    return ok({ original: marked, reversal: posted.value });
  }
}
