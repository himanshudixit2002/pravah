import { type ContractSuite } from '@pravah/testing';
import { type OrganizationId, type UserId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { type IsoDate } from '../../domain/dates';
import { nextFiscalYearBounds } from '../../domain/period';
import { type PeriodRepository } from '../../domain/ports';

export interface PeriodRepositoryFixture {
  readonly periods: PeriodRepository;
  readonly organizationId: OrganizationId;
  readonly actorId: UserId;
}

export const periodRepositoryContract: ContractSuite<PeriodRepositoryFixture> = (factory) => {
  it('creates a fiscal year with twelve periods on demand, locks, unlocks and closes', async () => {
    const f = await factory();
    const ensured = await f.periods.ensurePeriodFor(f.organizationId, '2026-04-10' as IsoDate, 4);
    expect(ensured.ok && ensured.value.fiscalYear).toMatchObject({
      label: '2026-27',
      status: 'open',
    });
    expect(ensured.ok && ensured.value.period).toMatchObject({
      startDate: '2026-04-01',
      endDate: '2026-04-30',
      status: 'open',
    });
    if (!ensured.ok) return;
    const same = await f.periods.ensurePeriodFor(f.organizationId, '2027-03-31' as IsoDate, 4);
    expect(same.ok && same.value.fiscalYear.id).toBe(ensured.value.fiscalYear.id);
    const periods = await f.periods.listPeriods(f.organizationId, ensured.value.fiscalYear.id);
    expect(periods.ok && periods.value).toHaveLength(12);
    const years = await f.periods.listFiscalYears(f.organizationId);
    expect(years.ok && years.value.map((y) => y.label)).toEqual(['2026-27']);
    const found = await f.periods.findFiscalYear(f.organizationId, ensured.value.fiscalYear.id);
    expect(found.ok && found.value?.label).toBe('2026-27');
    const period = await f.periods.findPeriod(f.organizationId, ensured.value.period.id);
    expect(period.ok && period.value?.id).toBe(ensured.value.period.id);
    const locked = await f.periods.lock(ensured.value.period, f.actorId, new Date());
    expect(locked.ok && locked.value).toMatchObject({
      status: 'locked',
      lockedBy: f.actorId,
      version: 2,
    });
    if (!locked.ok) return;
    const stale = await f.periods.lock(ensured.value.period, f.actorId, new Date());
    expect(stale.ok).toBe(false);
    const unlocked = await f.periods.unlock(locked.value, f.actorId, new Date());
    expect(unlocked.ok && unlocked.value).toMatchObject({
      status: 'open',
      lockedBy: null,
      version: 3,
    });
    const closingPeriod = periods.ok ? periods.value[11] : undefined;
    if (!closingPeriod) throw new Error('period');
    const closed = await f.periods.closeFiscalYear({
      fiscalYear: ensured.value.fiscalYear,
      closingJournal: null,
      closingPeriodId: closingPeriod.id,
      nextYear: nextFiscalYearBounds(ensured.value.fiscalYear, 4),
      by: f.actorId,
      at: new Date(),
    });
    expect(closed.ok && closed.value.fiscalYear.status).toBe('closed');
    expect(closed.ok && closed.value.nextFiscalYear.label).toBe('2027-28');
    const after = await f.periods.listPeriods(f.organizationId, ensured.value.fiscalYear.id);
    expect(after.ok && after.value.every((p) => p.status === 'locked')).toBe(true);
    const again = await f.periods.closeFiscalYear({
      fiscalYear: ensured.value.fiscalYear,
      closingJournal: null,
      closingPeriodId: closingPeriod.id,
      nextYear: nextFiscalYearBounds(ensured.value.fiscalYear, 4),
      by: f.actorId,
      at: new Date(),
    });
    expect(!again.ok && again.error.code).toBe('ACCT_FISCAL_YEAR_CLOSED');
  });
};
