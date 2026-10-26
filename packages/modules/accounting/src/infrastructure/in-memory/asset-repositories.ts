import {
  CommonErrors,
  Money,
  err,
  ok,
  type AsyncResult,
  type OrganizationId,
} from '@pravah/kernel';
import { type Budget } from '../../domain/budget';
import { type IsoDate } from '../../domain/dates';
import { AccountingErrors } from '../../domain/errors';
import { type ExchangeRate } from '../../domain/exchange-rate';
import { type DepreciationEntry, type FixedAsset } from '../../domain/fixed-asset';
import {
  type AccountId,
  type BudgetId,
  type FiscalYearId,
  type FixedAssetId,
  type PeriodId,
  type RecurringJournalId,
} from '../../domain/ids';
import { type Journal } from '../../domain/journal';
import {
  type BudgetRepository,
  type ExchangeRateRepository,
  type FixedAssetRepository,
  type PostJournalOptions,
  type RecurringJournalRepository,
} from '../../domain/ports';
import { type RecurringJournal } from '../../domain/recurring';
import { type InMemoryAccountingDatabase } from './database';

export class InMemoryBudgetRepository implements BudgetRepository {
  constructor(private readonly db: InMemoryAccountingDatabase) {}

  find(
    organizationId: OrganizationId,
    fiscalYearId: FiscalYearId,
    accountId: AccountId,
    branchId: Budget['branchId'],
  ): AsyncResult<Budget | null> {
    const b = [...this.db.budgets.values()].find(
      (x) =>
        x.organizationId === organizationId &&
        x.fiscalYearId === fiscalYearId &&
        x.accountId === accountId &&
        x.branchId === branchId,
    );
    return Promise.resolve(ok(b ?? null));
  }

  findById(organizationId: OrganizationId, id: BudgetId): AsyncResult<Budget | null> {
    const b = this.db.budgets.get(id);
    return Promise.resolve(ok(b?.organizationId === organizationId ? b : null));
  }

  list(organizationId: OrganizationId, fiscalYearId: FiscalYearId): AsyncResult<readonly Budget[]> {
    return Promise.resolve(
      ok(
        [...this.db.budgets.values()].filter(
          (b) => b.organizationId === organizationId && b.fiscalYearId === fiscalYearId,
        ),
      ),
    );
  }

  upsert(budget: Budget): AsyncResult<Budget> {
    const stored = this.db.budgets.get(budget.id);
    if (stored && stored.version !== budget.version)
      return Promise.resolve(err(CommonErrors.Conflict({ record: 'budget' })));
    const saved: Budget = { ...budget, version: stored ? stored.version + 1 : 1 };
    this.db.budgets.set(saved.id, saved);
    return Promise.resolve(ok(saved));
  }
}

export class InMemoryFixedAssetRepository implements FixedAssetRepository {
  constructor(private readonly db: InMemoryAccountingDatabase) {}

  findById(organizationId: OrganizationId, id: FixedAssetId): AsyncResult<FixedAsset | null> {
    const a = this.db.fixedAssets.get(id);
    return Promise.resolve(ok(a?.organizationId === organizationId ? a : null));
  }

  list(
    organizationId: OrganizationId,
    options: { readonly status?: FixedAsset['status'] | undefined } = {},
  ): AsyncResult<readonly FixedAsset[]> {
    return Promise.resolve(
      ok(
        [...this.db.fixedAssets.values()]
          .filter(
            (a) =>
              a.organizationId === organizationId &&
              (options.status === undefined || a.status === options.status),
          )
          .sort((a, b) => a.purchaseDate.localeCompare(b.purchaseDate)),
      ),
    );
  }

  create(input: {
    asset: FixedAsset;
    acquisitionJournal: Journal | null;
    posting: PostJournalOptions | null;
  }): AsyncResult<FixedAsset> {
    if (input.acquisitionJournal !== null && input.posting !== null) {
      const posted = this.db.postJournal(input.acquisitionJournal, input.posting);
      if (!posted.ok) return Promise.resolve(posted);
    }
    this.db.fixedAssets.set(input.asset.id, input.asset);
    return Promise.resolve(ok(input.asset));
  }

  listDepreciationEntries(
    organizationId: OrganizationId,
    assetId: FixedAssetId,
  ): AsyncResult<readonly DepreciationEntry[]> {
    return Promise.resolve(
      ok(
        [...this.db.depreciationEntries.values()]
          .filter((e) => e.organizationId === organizationId && e.assetId === assetId)
          .sort((a, b) => a.periodStart.localeCompare(b.periodStart)),
      ),
    );
  }

  /** Same checks as `acct_record_depreciation`: active asset, one entry per period, cap at cost - salvage. */
  recordDepreciation(input: {
    asset: FixedAsset;
    periodId: PeriodId;
    amount: Money;
    journal: Journal;
    posting: PostJournalOptions;
  }): AsyncResult<{ entry: DepreciationEntry; journal: Journal }> {
    const asset = this.db.fixedAssets.get(input.asset.id);
    if (asset?.organizationId !== input.asset.organizationId)
      return Promise.resolve(err(AccountingErrors.FixedAssetNotFound({ assetId: input.asset.id })));
    if (asset.status !== 'active')
      return Promise.resolve(err(AccountingErrors.FixedAssetDisposed({ assetId: asset.id })));
    const entries = [...this.db.depreciationEntries.values()].filter((e) => e.assetId === asset.id);
    if (entries.some((e) => e.periodId === input.periodId))
      return Promise.resolve(
        err(
          AccountingErrors.DepreciationAlreadyRun({ assetId: asset.id, periodId: input.periodId }),
        ),
      );
    const recorded = entries.reduce((sum, e) => sum.add(e.amount), Money.zero(asset.cost.currency));
    if (
      !input.amount.isPositive() ||
      recorded.add(input.amount).greaterThan(asset.cost.subtract(asset.salvage))
    )
      return Promise.resolve(
        err(
          AccountingErrors.FixedAssetInvalid({
            field: 'amount',
            reason: 'beyond cost less salvage',
          }),
        ),
      );
    const posted = this.db.postJournal(input.journal, input.posting);
    if (!posted.ok) return Promise.resolve(posted);
    const period = this.db.periods.get(input.periodId);
    const entry: DepreciationEntry = {
      id: this.db.ids.next<'DepreciationEntryId'>(),
      organizationId: asset.organizationId,
      assetId: asset.id,
      periodId: input.periodId,
      periodStart: period?.startDate ?? input.journal.journalDate,
      amount: input.amount,
      journalId: posted.value.id,
      createdAt: this.db.clock.now(),
    };
    this.db.depreciationEntries.set(entry.id, entry);
    return Promise.resolve(ok({ entry, journal: posted.value }));
  }

  /** Same checks as `acct_dispose_fixed_asset`: the stored version is the one the caller saw. */
  dispose(input: {
    asset: FixedAsset;
    journal: Journal;
    posting: PostJournalOptions;
  }): AsyncResult<{ asset: FixedAsset; journal: Journal }> {
    const stored = this.db.fixedAssets.get(input.asset.id);
    if (stored?.organizationId !== input.asset.organizationId)
      return Promise.resolve(err(AccountingErrors.FixedAssetNotFound({ assetId: input.asset.id })));
    if (stored.status === 'disposed')
      return Promise.resolve(err(AccountingErrors.FixedAssetDisposed({ assetId: stored.id })));
    if (stored.version !== input.asset.version - 1)
      return Promise.resolve(
        err(
          CommonErrors.Conflict({
            record: 'fixed_asset',
            actual: stored.version,
            expected: input.asset.version - 1,
          }),
        ),
      );
    const posted = this.db.postJournal(input.journal, input.posting);
    if (!posted.ok) return Promise.resolve(posted);
    this.db.fixedAssets.set(input.asset.id, input.asset);
    return Promise.resolve(ok({ asset: input.asset, journal: posted.value }));
  }
}

export class InMemoryRecurringJournalRepository implements RecurringJournalRepository {
  constructor(private readonly db: InMemoryAccountingDatabase) {}

  findById(
    organizationId: OrganizationId,
    id: RecurringJournalId,
  ): AsyncResult<RecurringJournal | null> {
    const r = this.db.recurring.get(id);
    return Promise.resolve(ok(r?.organizationId === organizationId ? r : null));
  }

  list(organizationId: OrganizationId): AsyncResult<readonly RecurringJournal[]> {
    return Promise.resolve(
      ok([...this.db.recurring.values()].filter((r) => r.organizationId === organizationId)),
    );
  }

  listDue(asOf: IsoDate): AsyncResult<readonly RecurringJournal[]> {
    return Promise.resolve(
      ok(
        [...this.db.recurring.values()]
          .filter((r) => r.isActive && r.nextRunAt <= asOf)
          .sort((a, b) => a.nextRunAt.localeCompare(b.nextRunAt)),
      ),
    );
  }

  create(recurring: RecurringJournal): AsyncResult<RecurringJournal> {
    this.db.recurring.set(recurring.id, recurring);
    return Promise.resolve(ok(recurring));
  }

  save(recurring: RecurringJournal): AsyncResult<RecurringJournal> {
    const stored = this.db.recurring.get(recurring.id);
    if (!stored)
      return Promise.resolve(err(AccountingErrors.RecurringJournalNotFound({ id: recurring.id })));
    if (stored.version !== recurring.version - 1)
      return Promise.resolve(
        err(
          CommonErrors.Conflict({
            record: 'recurring_journal',
            actual: stored.version,
            expected: recurring.version - 1,
          }),
        ),
      );
    this.db.recurring.set(recurring.id, recurring);
    return Promise.resolve(ok(recurring));
  }
}

/** TODO(later-multi-currency): in-memory rate table until the feature is built. */
export class InMemoryExchangeRateRepository implements ExchangeRateRepository {
  constructor(private readonly db: InMemoryAccountingDatabase) {}

  latest(base: string, quote: string, asOf: IsoDate): AsyncResult<ExchangeRate | null> {
    const found = this.db.exchangeRates
      .filter((r) => r.base === base && r.quote === quote && r.asOf <= asOf)
      .sort((a, b) => b.asOf.localeCompare(a.asOf))[0];
    return Promise.resolve(ok(found ?? null));
  }

  save(rate: ExchangeRate): AsyncResult<ExchangeRate> {
    this.db.exchangeRates.push(rate);
    return Promise.resolve(ok(rate));
  }
}
