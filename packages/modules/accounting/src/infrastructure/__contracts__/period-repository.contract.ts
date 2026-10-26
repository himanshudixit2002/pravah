import { type ContractSuite } from '@pravah/testing';
import { type OrganizationId, type UserId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { isoDate } from '../../domain/dates';
import { nextFiscalYearBounds, type AccountingPeriod } from '../../domain/period';
import { type PeriodChangeOptions, type PeriodRepository } from '../../domain/ports';

export interface PeriodRepositoryFixture {
  readonly periods: PeriodRepository;
  readonly organizationId: OrganizationId;
  readonly actorId: UserId;
}

function options(f: PeriodRepositoryFixture): PeriodChangeOptions {
  return { by: f.actorId, at: new Date('2026-05-01T00:00:00Z'), correlationId: 'contract' };
}

export const periodRepositoryContract: ContractSuite<PeriodRepositoryFixture> = (factory) => {
  it('creates a fiscal year with twelve calendar-month periods on demand', async () => {
    const f = await factory();
    const ensured = await f.periods.ensurePeriodFor(f.organizationId, isoDate('2026-04-10'), 4);
    if (!ensured.ok) throw new Error(ensured.error.toString());
    expect(ensured.value.fiscalYear).toMatchObject({
      label: '2026-27',
      startDate: '2026-04-01',
      endDate: '2027-03-31',
      status: 'open',
    });
    expect(ensured.value.period).toMatchObject({
      startDate: '2026-04-01',
      endDate: '2026-04-30',
      status: 'open',
    });
    const same = await f.periods.ensurePeriodFor(f.organizationId, isoDate('2027-03-31'), 4);
    expect(same.ok && same.value.fiscalYear.id).toBe(ensured.value.fiscalYear.id);
    expect(same.ok && same.value.period.startDate).toBe('2027-03-01');
    const periods = await f.periods.listPeriods(f.organizationId, ensured.value.fiscalYear.id);
    expect(periods.ok && periods.value.map((p) => p.startDate.slice(5, 7))).toEqual([
      '04',
      '05',
      '06',
      '07',
      '08',
      '09',
      '10',
      '11',
      '12',
      '01',
      '02',
      '03',
    ]);
    const years = await f.periods.listFiscalYears(f.organizationId);
    expect(years.ok && years.value.map((y) => y.label)).toEqual(['2026-27']);
    const found = await f.periods.findFiscalYear(f.organizationId, ensured.value.fiscalYear.id);
    expect(found.ok && found.value?.label).toBe('2026-27');
    const period = await f.periods.findPeriod(f.organizationId, ensured.value.period.id);
    expect(period.ok && period.value?.id).toBe(ensured.value.period.id);
    const all = await f.periods.listPeriods(f.organizationId);
    expect(all.ok && all.value).toHaveLength(12);
  });

  it('locks and unlocks with optimistic versions and refuses invalid transitions', async () => {
    const f = await factory();
    const ensured = await f.periods.ensurePeriodFor(f.organizationId, isoDate('2026-04-10'), 4);
    if (!ensured.ok) throw new Error('setup');
    const locked = await f.periods.lock(ensured.value.period, options(f));
    expect(locked.ok && locked.value).toMatchObject({
      status: 'locked',
      lockedBy: f.actorId,
      version: 2,
    });
    if (!locked.ok) return;
    const stale = await f.periods.lock(ensured.value.period, options(f));
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const twice = await f.periods.lock(locked.value, options(f));
    expect(!twice.ok && twice.error.code).toBe('INVALID_STATE_TRANSITION');
    const unlocked = await f.periods.unlock(locked.value, options(f));
    expect(unlocked.ok && unlocked.value).toMatchObject({
      status: 'open',
      lockedBy: null,
      lockedAt: null,
      version: 3,
    });
    if (!unlocked.ok) return;
    const reopen = await f.periods.unlock(unlocked.value, options(f));
    expect(!reopen.ok && reopen.error.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('closes a year: periods locked, next year opened, the closed year stays sealed', async () => {
    const f = await factory();
    const ensured = await f.periods.ensurePeriodFor(f.organizationId, isoDate('2026-04-10'), 4);
    if (!ensured.ok) throw new Error('setup');
    const year = ensured.value.fiscalYear;
    const periods = await f.periods.listPeriods(f.organizationId, year.id);
    const closingPeriod: AccountingPeriod | undefined = periods.ok ? periods.value[11] : undefined;
    if (!closingPeriod) throw new Error('period');
    // The final month may already be locked: closing still succeeds.
    expect((await f.periods.lock(closingPeriod, options(f))).ok).toBe(true);
    const command = {
      fiscalYear: year,
      closingJournal: null,
      closingPeriodId: closingPeriod.id,
      nextYear: nextFiscalYearBounds(year, 4),
      by: f.actorId,
      at: new Date('2027-04-05T00:00:00Z'),
      correlationId: 'contract',
    };
    const closed = await f.periods.closeFiscalYear(command);
    expect(closed.ok && closed.value.fiscalYear).toMatchObject({
      status: 'closed',
      closingJournalId: null,
    });
    expect(closed.ok && closed.value.nextFiscalYear).toMatchObject({
      label: '2027-28',
      startDate: '2027-04-01',
      status: 'open',
    });
    const after = await f.periods.listPeriods(f.organizationId, year.id);
    expect(after.ok && after.value.every((p) => p.status === 'locked')).toBe(true);
    const first = after.ok ? after.value[0] : undefined;
    if (!first) throw new Error('period');
    const reopen = await f.periods.unlock(first, options(f));
    expect(!reopen.ok && reopen.error.code).toBe('ACCT_FISCAL_YEAR_CLOSED');
    const again = await f.periods.closeFiscalYear(command);
    expect(!again.ok && again.error.code).toBe('ACCT_FISCAL_YEAR_CLOSED');
    const next = await f.periods.ensurePeriodFor(f.organizationId, isoDate('2027-04-15'), 4);
    expect(next.ok && closed.ok && next.value.fiscalYear.id).toBe(
      closed.ok ? closed.value.nextFiscalYear.id : '',
    );
  });
};
