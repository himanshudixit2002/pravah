import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { type IsoDate } from '../../domain/dates';
import { AccountingErrors } from '../../domain/errors';
import { type FiscalYearId, type PeriodId } from '../../domain/ids';
import { type Journal } from '../../domain/journal';
import { transitionPeriod, type AccountingPeriod, type FiscalYear } from '../../domain/period';
import {
  type CloseFiscalYearCommand,
  type PeriodChangeOptions,
  type PeriodRepository,
} from '../../domain/ports';
import { type InMemoryAccountingDatabase } from './database';

export class InMemoryPeriodRepository implements PeriodRepository {
  constructor(private readonly db: InMemoryAccountingDatabase) {}

  findFiscalYear(organizationId: OrganizationId, id: FiscalYearId): AsyncResult<FiscalYear | null> {
    const fy = this.db.fiscalYears.get(id);
    return Promise.resolve(ok(fy?.organizationId === organizationId ? fy : null));
  }

  listFiscalYears(organizationId: OrganizationId): AsyncResult<readonly FiscalYear[]> {
    return Promise.resolve(
      ok(this.db.yearsOf(organizationId).sort((a, b) => a.startDate.localeCompare(b.startDate))),
    );
  }

  findPeriod(organizationId: OrganizationId, id: PeriodId): AsyncResult<AccountingPeriod | null> {
    const p = this.db.periods.get(id);
    return Promise.resolve(ok(p?.organizationId === organizationId ? p : null));
  }

  listPeriods(
    organizationId: OrganizationId,
    fiscalYearId?: FiscalYearId,
  ): AsyncResult<readonly AccountingPeriod[]> {
    return Promise.resolve(
      ok(
        [...this.db.periods.values()]
          .filter(
            (p) =>
              p.organizationId === organizationId &&
              (fiscalYearId === undefined || p.fiscalYearId === fiscalYearId),
          )
          .sort((a, b) => a.startDate.localeCompare(b.startDate)),
      ),
    );
  }

  ensurePeriodFor(
    organizationId: OrganizationId,
    date: IsoDate,
    fiscalYearStartMonth: number,
  ): AsyncResult<{ fiscalYear: FiscalYear; period: AccountingPeriod }> {
    return Promise.resolve(ok(this.db.ensurePeriod(organizationId, date, fiscalYearStartMonth)));
  }

  lock(period: AccountingPeriod, options: PeriodChangeOptions): AsyncResult<AccountingPeriod> {
    return Promise.resolve(this.change(period, 'lock', options));
  }

  unlock(period: AccountingPeriod, options: PeriodChangeOptions): AsyncResult<AccountingPeriod> {
    return Promise.resolve(this.change(period, 'unlock', options));
  }

  private change(
    period: AccountingPeriod,
    event: 'lock' | 'unlock',
    options: PeriodChangeOptions,
  ): Result<AccountingPeriod> {
    const stored = this.db.periods.get(period.id);
    if (stored?.organizationId !== period.organizationId)
      return err(AccountingErrors.PeriodNotFound({ periodId: period.id }));
    if (stored.version !== period.version)
      return err(
        CommonErrors.Conflict({
          record: 'period',
          actual: stored.version,
          expected: period.version,
        }),
      );
    const moved = transitionPeriod(stored.status, event);
    if (!moved.ok) return moved;
    if (event === 'unlock' && this.db.fiscalYears.get(stored.fiscalYearId)?.status === 'closed')
      return err(AccountingErrors.FiscalYearClosed({ fiscalYearId: stored.fiscalYearId }));
    const saved: AccountingPeriod = {
      ...stored,
      status: moved.value,
      lockedBy: moved.value === 'locked' ? options.by : null,
      lockedAt: moved.value === 'locked' ? options.at : null,
      version: stored.version + 1,
    };
    this.db.periods.set(saved.id, saved);
    return ok(saved);
  }

  closeFiscalYear(input: CloseFiscalYearCommand): AsyncResult<{
    fiscalYear: FiscalYear;
    closingJournal: Journal | null;
    nextFiscalYear: FiscalYear;
  }> {
    const stored = this.db.fiscalYears.get(input.fiscalYear.id);
    if (stored?.organizationId !== input.fiscalYear.organizationId)
      return Promise.resolve(
        err(AccountingErrors.FiscalYearNotFound({ fiscalYearId: input.fiscalYear.id })),
      );
    if (stored.status === 'closed')
      return Promise.resolve(err(AccountingErrors.FiscalYearClosed({ fiscalYearId: stored.id })));
    const earlier = this.db
      .yearsOf(stored.organizationId)
      .find((y) => y.status === 'open' && y.endDate < stored.startDate);
    if (earlier !== undefined)
      return Promise.resolve(err(AccountingErrors.PreviousYearOpen({ fiscalYearId: earlier.id })));
    let closingJournal: Journal | null = null;
    if (input.closingJournal !== null) {
      // The closing entries may land in a final month that is already locked: the year is sealed next.
      const posted = this.db.postJournal(
        input.closingJournal,
        {
          periodId: input.closingPeriodId,
          fiscalYearLabel: stored.label,
          by: input.by,
          at: input.at,
          correlationId: input.correlationId,
          causationId: null,
        },
        { allowLockedPeriod: true },
      );
      if (!posted.ok) return Promise.resolve(posted);
      closingJournal = posted.value;
    }
    for (const period of this.db.periods.values()) {
      if (period.fiscalYearId === stored.id && period.status === 'open') {
        this.db.periods.set(period.id, {
          ...period,
          status: 'locked',
          lockedBy: input.by,
          lockedAt: input.at,
          version: period.version + 1,
        });
      }
    }
    const closed: FiscalYear = {
      ...stored,
      status: 'closed',
      closedAt: input.at,
      closingJournalId: closingJournal?.id ?? null,
      version: stored.version + 1,
    };
    this.db.fiscalYears.set(closed.id, closed);
    const nextFiscalYear = this.db.createFiscalYear(stored.organizationId, input.nextYear);
    return Promise.resolve(ok({ fiscalYear: closed, closingJournal, nextFiscalYear }));
  }
}
