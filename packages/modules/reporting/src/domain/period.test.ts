import { describe, expect, it } from 'vitest';
import { deltaBasisPoints, directionOf, shareBasisPoints } from './comparison';
import { unsafeLocalDate } from './local-date';
import {
  MAX_RANGE_DAYS,
  PERIODS,
  dayRange,
  isPeriod,
  precedingRange,
  rangeContains,
  rangeLength,
  resolvePeriod,
} from './period';

const d = unsafeLocalDate;
const today = d('2026-10-26');

describe('resolvePeriod', () => {
  it.each([
    ['today', ['2026-10-26', '2026-10-26'], ['2026-10-25', '2026-10-25']],
    ['7d', ['2026-10-20', '2026-10-26'], ['2026-10-13', '2026-10-19']],
    ['30d', ['2026-09-27', '2026-10-26'], ['2026-08-28', '2026-09-26']],
    ['mtd', ['2026-10-01', '2026-10-26'], ['2026-09-01', '2026-09-26']],
    ['qtd', ['2026-10-01', '2026-10-26'], ['2026-07-01', '2026-07-26']],
    ['ytd', ['2026-04-01', '2026-10-26'], ['2025-04-01', '2025-10-26']],
  ] as const)('%s compares with the equivalent previous span', (period, current, previous) => {
    const ranges = resolvePeriod(period, today);
    expect(ranges.current).toEqual({ from: current[0], to: current[1] });
    expect(ranges.previous).toEqual({ from: previous[0], to: previous[1] });
  });

  it('caps "to date" comparisons at the previous period end', () => {
    expect(resolvePeriod('mtd', d('2026-03-31')).previous).toEqual({
      from: '2026-02-01',
      to: '2026-02-28',
    });
    expect(resolvePeriod('qtd', d('2026-03-31')).previous).toEqual({
      from: '2025-10-01',
      to: '2025-12-29',
    });
    expect(resolvePeriod('ytd', d('2026-02-10')).current.from).toBe('2025-04-01');
    expect(resolvePeriod('ytd', d('2026-02-10')).previous).toEqual({
      from: '2024-04-01',
      to: '2025-02-10',
    });
  });

  it('follows the configured fiscal year start', () => {
    expect(resolvePeriod('ytd', today, 1).current).toEqual({
      from: '2026-01-01',
      to: '2026-10-26',
    });
  });

  it('knows its periods', () => {
    expect(PERIODS).toHaveLength(6);
    expect(isPeriod('mtd')).toBe(true);
    expect(isPeriod('week')).toBe(false);
  });
});

describe('day ranges', () => {
  it('rejects reversed and overlong ranges', () => {
    expect(dayRange(d('2026-10-02'), d('2026-10-01')).ok).toBe(false);
    const long = dayRange(d('2000-01-01'), d('2026-01-01'));
    expect(long.ok).toBe(false);
    expect(!long.ok && long.error.code).toBe('REPORTING_RANGE_INVALID');
    expect(dayRange(d('2026-10-01'), d('2026-10-01'))).toEqual({
      ok: true,
      value: { from: '2026-10-01', to: '2026-10-01' },
    });
    expect(MAX_RANGE_DAYS).toBeGreaterThan(3_650);
  });

  it('measures, contains and precedes', () => {
    const range = { from: d('2026-10-01'), to: d('2026-10-10') };
    expect(rangeLength(range)).toBe(10);
    expect(rangeContains(range, d('2026-10-10'))).toBe(true);
    expect(rangeContains(range, d('2026-10-11'))).toBe(false);
    expect(precedingRange(range)).toEqual({ from: '2026-09-21', to: '2026-09-30' });
  });
});

describe('period comparison math', () => {
  it('computes the change in basis points, half away from zero', () => {
    expect(deltaBasisPoints(150n, 100n)).toBe(5_000n);
    expect(deltaBasisPoints(50n, 100n)).toBe(-5_000n);
    expect(deltaBasisPoints(1n, 3n)).toBe(-6_667n);
    expect(deltaBasisPoints(2n, 3n)).toBe(-3_333n);
    expect(deltaBasisPoints(100n, 100n)).toBe(0n);
  });

  it('has no percentage against a zero baseline', () => {
    expect(deltaBasisPoints(0n, 0n)).toBe(0n);
    expect(deltaBasisPoints(500n, 0n)).toBeNull();
    expect(deltaBasisPoints(-500n, 0n)).toBeNull();
  });

  it('compares negative baselines by magnitude', () => {
    expect(deltaBasisPoints(0n, -100n)).toBe(10_000n);
    expect(deltaBasisPoints(-150n, -100n)).toBe(-5_000n);
  });

  it('names the direction', () => {
    expect(directionOf(5n, 5n)).toBe('flat');
    expect(directionOf(5n, 0n)).toBe('new');
    expect(directionOf(-5n, 0n)).toBe('down');
    expect(directionOf(7n, 5n)).toBe('up');
    expect(directionOf(3n, 5n)).toBe('down');
  });

  it('computes shares', () => {
    expect(shareBasisPoints(1n, 3n)).toBe(3_333n);
    expect(shareBasisPoints(1n, 0n)).toBeNull();
  });
});
