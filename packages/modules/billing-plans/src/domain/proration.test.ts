import { Money } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addBillingCycle, addDays, daysBetweenCeil, fiscalYearLabel } from './billing-cycle';
import { prorate } from './proration';

const inr = (minor: number | bigint) => Money.of(minor, 'INR');
const APR_1 = new Date('2026-04-01T00:00:00.000Z');
const MAY_1 = new Date('2026-05-01T00:00:00.000Z');

describe('prorate', () => {
  it('matches the documented fixed example (also asserted in pgTAP)', () => {
    // Growth -> Pro monthly, 10 of 30 days used: credit 66600, charge 199933, net 133333.
    const result = prorate({
      currentPrice: inr(99_900),
      newPrice: inr(299_900),
      periodStart: APR_1,
      periodEnd: MAY_1,
      now: new Date('2026-04-11T00:00:00.000Z'),
    });
    expect(result).toMatchObject({ totalDays: 30, remainingDays: 20 });
    expect(result.credit.amount).toBe(66_600n);
    expect(result.charge.amount).toBe(199_933n);
    expect(result.net.amount).toBe(133_333n);
  });

  it('rounds half up like the SQL function', () => {
    // 101 paise x 15 / 30 = 50.5 -> 51
    const result = prorate({
      currentPrice: inr(0),
      newPrice: inr(101),
      periodStart: APR_1,
      periodEnd: MAY_1,
      now: new Date('2026-04-16T00:00:00.000Z'),
    });
    expect(result.remainingDays).toBe(15);
    expect(result.charge.amount).toBe(51n);
    expect(result.net.amount).toBe(51n);
  });

  it('counts a started day as a whole day and clamps outside the period', () => {
    const base = {
      currentPrice: inr(3000),
      newPrice: inr(6000),
      periodStart: APR_1,
      periodEnd: MAY_1,
    };
    expect(prorate({ ...base, now: new Date('2026-04-10T13:00:00.000Z') }).remainingDays).toBe(21);
    expect(prorate({ ...base, now: new Date('2026-03-01T00:00:00.000Z') }).remainingDays).toBe(30);
    const after = prorate({ ...base, now: new Date('2026-06-01T00:00:00.000Z') });
    expect(after.remainingDays).toBe(0);
    expect(after.net.isZero()).toBe(true);
    const zeroLength = prorate({ ...base, periodEnd: APR_1, now: APR_1 });
    expect(zeroLength.totalDays).toBe(1);
  });

  it('never charges more than the full new price and never a negative amount', () => {
    const periodStart = APR_1.getTime();
    fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10_000_000_00n }),
        fc.bigInt({ min: 0n, max: 10_000_000_00n }),
        fc.integer({ min: 1, max: 366 }),
        fc.integer({ min: -5 * 86_400_000, max: 400 * 86_400_000 }),
        (current, next, periodDays, offsetMs) => {
          const result = prorate({
            currentPrice: inr(current),
            newPrice: inr(next),
            periodStart: new Date(periodStart),
            periodEnd: new Date(periodStart + periodDays * 86_400_000),
            now: new Date(periodStart + offsetMs),
          });
          expect(result.net.amount).toBeGreaterThanOrEqual(0n);
          expect(result.net.amount).toBeLessThanOrEqual(next);
          expect(result.charge.amount).toBeLessThanOrEqual(next);
          expect(result.credit.amount).toBeLessThanOrEqual(current);
          expect(result.remainingDays).toBeLessThanOrEqual(result.totalDays);
          expect(result.remainingDays).toBeGreaterThanOrEqual(0);
          if (next <= current) expect(result.net.amount).toBe(0n);
        },
      ),
    );
  });

  it('is deterministic and uses the whole period when the change happens at period start', () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10_000_000n }),
        fc.bigInt({ min: 0n, max: 10_000_000n }),
        (a, b) => {
          const input = {
            currentPrice: inr(a),
            newPrice: inr(b),
            periodStart: APR_1,
            periodEnd: MAY_1,
            now: APR_1,
          };
          const first = prorate(input);
          expect(prorate(input)).toEqual(first);
          expect(first.charge.amount).toBe(b);
          expect(first.credit.amount).toBe(a);
        },
      ),
    );
  });
});

describe('billing cycle arithmetic', () => {
  it('adds months and years with Postgres day clamping', () => {
    expect(addBillingCycle(new Date('2026-01-31T10:00:00.000Z'), 'month').toISOString()).toBe(
      '2026-02-28T10:00:00.000Z',
    );
    expect(addBillingCycle(new Date('2026-12-15T00:00:00.000Z'), 'month').toISOString()).toBe(
      '2027-01-15T00:00:00.000Z',
    );
    expect(addBillingCycle(new Date('2024-02-29T00:00:00.000Z'), 'year').toISOString()).toBe(
      '2025-02-28T00:00:00.000Z',
    );
    expect(addBillingCycle(new Date('2026-04-01T00:00:00.000Z'), 'month', 3).toISOString()).toBe(
      '2026-07-01T00:00:00.000Z',
    );
    expect(addBillingCycle(new Date('2026-11-30T00:00:00.000Z'), 'month', 3).toISOString()).toBe(
      '2027-02-28T00:00:00.000Z',
    );
  });

  it('computes days, grace offsets and fiscal years', () => {
    expect(daysBetweenCeil(APR_1, MAY_1)).toBe(30);
    expect(daysBetweenCeil(MAY_1, APR_1)).toBe(0);
    expect(daysBetweenCeil(APR_1, new Date('2026-04-01T00:00:01.000Z'))).toBe(1);
    expect(addDays(APR_1, 7).toISOString()).toBe('2026-04-08T00:00:00.000Z');
    expect(fiscalYearLabel(APR_1)).toBe('2026-27');
    expect(fiscalYearLabel(new Date('2026-03-31T00:00:00.000Z'))).toBe('2025-26');
    expect(fiscalYearLabel(new Date('2099-12-01T00:00:00.000Z'))).toBe('2099-00');
  });
});
