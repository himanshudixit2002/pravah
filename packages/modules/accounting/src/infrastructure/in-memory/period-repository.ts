import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { AccountingErrors } from '../../domain/errors';
import { type FiscalYearId, type PeriodId } from '../../domain/ids';
import { type Journal } from '../../domain/journal';
import { type AccountingPeriod, type FiscalYear } from '../../domain/period';
import { type CloseFiscalYearCommand, type PeriodRepository } from '../../domain/ports';
import { type InMemoryAccountingDatabase } from './database';

export class InMemoryPeriodRepository implements PeriodRepository {
  constructor(private readonly db: InMemoryAccountingDatabase) {}

  findFiscalYear(organizationId: OrganizationId, id: FiscalYearId): AsyncResult<FiscalYear | null> {
    const fy = this.db.fiscalYears.get(id);
    return Promise.resolve(ok(fy?.organizationId === organizationId ? fy : null));
  }

  listFiscalYears(organizationId: OrganizationId): AsyncResult<readonly FiscalYear[]> {
    return Promise.resolve(
      ok(
        [...this.db.fiscalYears.values()]
          .filter((f) => f.organizationId === organizationId)
          .sort((a, b) => a.startDate.localeCompare(b.startDate)),
      ),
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
    date: Parameters<InMemoryAccountingDatabase['ensurePeriod']>[1],
    fiscalYearStartMonth: number,
  ) {
    return Promise.resolve(ok(this.db.ensurePeriod(organizationId, date, fiscalYearStartMonth)));
  }

  lock(period: AccountingPeriod, by: UserId, at: Date): AsyncResult<AccountingPeriod> {
    return this.setStatus(period, 'locked', by, at);
  }

  unlock(period: AccountingPeriod, by: UserId, at: Date): AsyncResult<AccountingPeriod> {
    return this.setStatus(period, 'open', by, at);
  }

  private setStatus(
    period: AccountingPeriod,
    status: AccountingPeriod['status'],
    by: UserId,
    at: Date,
  ): AsyncResult<AccountingPeriod> {
    const stored = this.db.periods.get(period.id);
    if (!stored)
      return Promise.resolve(err(AccountingErrors.PeriodNotFound({ periodId: period.id })));
    if (stored.version !== period.version)
      return Promise.resolve(
        err(
          CommonErrors.Conflict({
            record: 'period',
            actual: stored.version,
            expected: period.version,
          }),
        ),
      );
    const saved: AccountingPeriod = {
      ...stored,
      status,
      lockedBy: status === 'locked' ? by : null,
      lockedAt: status === 'locked' ? at : null,
      version: stored.version + 1,
    };
    this.db.periods.set(saved.id, saved);
    return Promise.resolve(ok(saved));
  }

  closeFiscalYear(input: CloseFiscalYearCommand): AsyncResult<{
    fiscalYear: FiscalYear;
    closingJournal: Journal | null;
    nextFiscalYear: FiscalYear;
  }> {
    const stored = this.db.fiscalYears.get(input.fiscalYear.id);
    if (!stored)
      return Promise.resolve(
        err(AccountingErrors.FiscalYearNotFound({ fiscalYearId: input.fiscalYear.id })),
      );
    if (stored.status === 'closed')
      return Promise.resolve(err(AccountingErrors.FiscalYearClosed({ fiscalYearId: stored.id })));
    let closingJournal: Journal | null = null;
    if (input.closingJournal !== null) {
      const posted = this.db.postJournal(input.closingJournal, {
        periodId: input.closingPeriodId,
        fiscalYearLabel: stored.label,
        by: input.by,
        at: input.at,
      });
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
