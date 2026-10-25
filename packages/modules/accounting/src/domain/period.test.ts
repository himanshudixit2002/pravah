import { describe, expect, it } from 'vitest';
import { isoDate } from './dates';
import {
  fiscalYearBounds,
  monthlyPeriods,
  nextFiscalYearBounds,
  periodContaining,
  periodsOverlapping,
  transitionFiscalYear,
  transitionPeriod,
} from './period';

describe('fiscal years and periods', () => {
  it('computes Indian and calendar fiscal years', () => {
    expect(fiscalYearBounds(isoDate('2026-04-01'), 4)).toEqual({
      label: '2026-27',
      startDate: '2026-04-01',
      endDate: '2027-03-31',
    });
    expect(fiscalYearBounds(isoDate('2026-03-31'), 4).label).toBe('2025-26');
    expect(fiscalYearBounds(isoDate('2026-06-15'), 1)).toEqual({
      label: '2026',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
    });
    expect(nextFiscalYearBounds(fiscalYearBounds(isoDate('2026-04-01'), 4), 4).label).toBe(
      '2027-28',
    );
  });

  it('splits a year into twelve calendar months aligned to the bounds', () => {
    const periods = monthlyPeriods(fiscalYearBounds(isoDate('2026-04-01'), 4));
    expect(periods).toHaveLength(12);
    expect(periods[0]).toEqual({ start: '2026-04-01', end: '2026-04-30' });
    expect(periods[11]).toEqual({ start: '2027-03-01', end: '2027-03-31' });
    const found = periodContaining(
      periods.map((p) => ({ startDate: p.start, endDate: p.end })),
      isoDate('2026-12-25'),
    );
    expect(found?.startDate).toBe('2026-12-01');
    expect(periodContaining([], isoDate('2026-12-25'))).toBeNull();
    expect(
      periodsOverlapping(
        periods.map((p) => ({ startDate: p.start, endDate: p.end })),
        isoDate('2026-05-15'),
        isoDate('2026-07-01'),
      ),
    ).toHaveLength(3);
  });

  it('locks and unlocks periods and closes years once', () => {
    expect(transitionPeriod('open', 'lock')).toEqual({ ok: true, value: 'locked' });
    expect(transitionPeriod('locked', 'unlock')).toEqual({ ok: true, value: 'open' });
    const twice = transitionPeriod('locked', 'lock');
    expect(!twice.ok && twice.error.code).toBe('INVALID_STATE_TRANSITION');
    expect(transitionFiscalYear('open', 'close')).toEqual({ ok: true, value: 'closed' });
    const closed = transitionFiscalYear('closed', 'close');
    expect(!closed.ok && closed.error.code).toBe('INVALID_STATE_TRANSITION');
  });
});
