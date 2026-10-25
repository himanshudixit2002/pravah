import fc from 'fast-check';
import { Money, SequentialIdGenerator } from '@pravah/kernel';
import { WELL_KNOWN, money } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { isoDate, isoDateFromParts } from './dates';
import {
  depreciationSchedule,
  depreciationSourceId,
  derivedWdvRateBasisPoints,
  disposalLines,
  disposeAsset,
  scheduleFor,
  validateFixedAssetTerms,
  type DepreciationInput,
  type FixedAsset,
} from './fixed-asset';

const base: DepreciationInput = {
  method: 'slm',
  cost: money.inr(120_000),
  salvage: money.inr(12_000),
  lifeYears: 3,
  startDate: isoDate('2026-04-01'),
  fyStartMonth: 4,
};

describe('depreciation schedules', () => {
  it('SLM spreads cost minus salvage evenly over the life', () => {
    const schedule = depreciationSchedule(base);
    expect(schedule).toHaveLength(36);
    expect(schedule[0]).toMatchObject({
      periodStart: '2026-04-01',
      periodEnd: '2026-04-30',
      fiscalYearLabel: '2026-27',
    });
    expect(schedule[0]?.openingBookValue.equals(money.inr(120_000))).toBe(true);
    expect(schedule[0]?.depreciation.equals(money.inr(3_000))).toBe(true);
    expect(schedule.at(-1)?.closingBookValue.equals(money.inr(12_000))).toBe(true);
    const total = Money.sum(
      schedule.map((e) => e.depreciation),
      'INR',
    );
    expect(total.equals(money.inr(108_000))).toBe(true);
  });

  it('a mid-year start is pro-rated by months and rolls into the following years', () => {
    const schedule = depreciationSchedule({ ...base, startDate: isoDate('2026-10-15') });
    const byYear = new Map<string, Money>();
    for (const e of schedule)
      byYear.set(
        e.fiscalYearLabel,
        (byYear.get(e.fiscalYearLabel) ?? money.zero()).add(e.depreciation),
      );
    expect([...byYear.keys()]).toEqual(['2026-27', '2027-28', '2028-29', '2029-30']);
    expect(byYear.get('2026-27')?.equals(money.inr(18_000))).toBe(true);
    expect(byYear.get('2029-30')?.equals(money.inr(18_000))).toBe(true);
  });

  it('WDV applies the rate to the opening book value and closes to salvage in the last year', () => {
    const schedule = depreciationSchedule({
      ...base,
      method: 'wdv',
      rateBasisPoints: 4000n,
      lifeYears: 2,
    });
    expect(schedule).toHaveLength(24);
    const firstYear = Money.sum(
      schedule.slice(0, 12).map((e) => e.depreciation),
      'INR',
    );
    expect(firstYear.equals(money.inr(48_000))).toBe(true);
    expect(schedule.at(-1)?.closingBookValue.equals(money.inr(12_000))).toBe(true);
    const derived = derivedWdvRateBasisPoints(money.inr(100), money.inr(10), 2);
    expect(derived).toBe(6838n);
    expect(derivedWdvRateBasisPoints(money.inr(100), money.zero(), 1)).toBe(9500n);
  });

  it('derives WDV rates exactly, rounding half up to the basis point', () => {
    // 1 - (1/16)^(1/4) = 0.5 exactly: 5000 bp, no float noise.
    expect(derivedWdvRateBasisPoints(money.inr(1_600), money.inr(100), 4)).toBe(5000n);
    // 1 - 0.25^(1/2) = 0.5.
    expect(derivedWdvRateBasisPoints(money.inr(400), money.inr(100), 2)).toBe(5000n);
    // Indian Companies Act style: 5% residual over 15 years gives 18.10%.
    expect(derivedWdvRateBasisPoints(money.inr(100_000), money.zero(), 15)).toBe(1810n);
    // Salvage equal to cost derives the minimum rate; a 1-paisa cost still yields a valid rate.
    expect(derivedWdvRateBasisPoints(money.inr(100), money.inr(100), 3)).toBe(1n);
    expect(derivedWdvRateBasisPoints(money.paise(1), money.zero(), 1)).toBe(10_000n);
  });

  it('property: the derived WDV rate matches the real-number formula to the basis point', () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 10_000n, max: 10_000_000_000n }),
        fc.integer({ min: 1, max: 95 }),
        fc.integer({ min: 1, max: 30 }),
        (costMinor, residualPct, life) => {
          const cost = Money.of(costMinor, 'INR');
          const salvage = cost.multiplyRational(BigInt(residualPct), 100n);
          const derived = Number(derivedWdvRateBasisPoints(cost, salvage, life));
          const real =
            (1 - Math.pow(Number(salvage.amount) / Number(costMinor), 1 / life)) * 10_000;
          expect(Math.abs(derived - real)).toBeLessThanOrEqual(0.5 + 1e-6);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('returns nothing for invalid terms or a fully-salvaged asset', () => {
    expect(depreciationSchedule({ ...base, salvage: money.inr(120_000) })).toEqual([]);
    expect(depreciationSchedule({ ...base, lifeYears: 0 })).toEqual([]);
    expect(validateFixedAssetTerms({ ...base, cost: money.zero() }).ok).toBe(false);
    expect(validateFixedAssetTerms({ ...base, salvage: money.inr(-1) }).ok).toBe(false);
    expect(validateFixedAssetTerms({ ...base, lifeYears: 61 }).ok).toBe(false);
    expect(validateFixedAssetTerms({ ...base, rateBasisPoints: 0n }).ok).toBe(false);
    expect(validateFixedAssetTerms({ ...base, fyStartMonth: 13 }).ok).toBe(false);
    expect(validateFixedAssetTerms(base).ok).toBe(true);
  });

  it('property: total depreciation equals cost minus salvage and book value never drops below salvage', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('slm' as const, 'wdv' as const),
        fc.bigInt({ min: 1_000n, max: 50_000_000n }),
        fc.bigInt({ min: 0n, max: 100n }),
        fc.integer({ min: 1, max: 15 }),
        fc.integer({ min: 2020, max: 2030 }),
        fc.integer({ min: 1, max: 12 }),
        fc.integer({ min: 1, max: 28 }),
        fc.integer({ min: 1, max: 12 }),
        fc.option(fc.bigInt({ min: 100n, max: 9_000n }), { nil: null }),
        (method, costMinor, salvagePct, lifeYears, year, month, day, fyStartMonth, rate) => {
          const cost = Money.of(costMinor, 'INR');
          const salvage = cost.multiplyRational(salvagePct, 100n);
          const schedule = depreciationSchedule({
            method,
            cost,
            salvage,
            lifeYears,
            startDate: isoDateFromParts(year, month, day),
            fyStartMonth,
            rateBasisPoints: method === 'wdv' ? rate : null,
          });
          if (cost.equals(salvage)) {
            expect(schedule).toEqual([]);
            return;
          }
          expect(schedule).toHaveLength(lifeYears * 12);
          const total = Money.sum(
            schedule.map((e) => e.depreciation),
            'INR',
          );
          expect(total.equals(cost.subtract(salvage))).toBe(true);
          let book = cost;
          for (const entry of schedule) {
            expect(entry.openingBookValue.equals(book)).toBe(true);
            expect(entry.depreciation.isNegative()).toBe(false);
            book = entry.closingBookValue;
            expect(book.greaterThanOrEqual(salvage)).toBe(true);
            expect(
              entry.closingBookValue.equals(entry.openingBookValue.subtract(entry.depreciation)),
            ).toBe(true);
          }
          expect(book.equals(salvage)).toBe(true);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('builds the schedule from an asset and disposes it once', () => {
    const ids = new SequentialIdGenerator();
    const asset: FixedAsset = {
      id: ids.next<'FixedAssetId'>(),
      organizationId: WELL_KNOWN.organizationA,
      name: 'Espresso machine',
      assetAccountId: ids.next<'AccountId'>(),
      depreciationAccountId: ids.next<'AccountId'>(),
      accumulatedAccountId: ids.next<'AccountId'>(),
      cost: money.inr(60_000),
      salvage: money.inr(0),
      purchaseDate: isoDate('2026-04-01'),
      method: 'slm',
      lifeYears: 5,
      rateBasisPoints: null,
      status: 'active',
      disposedAt: null,
      disposalValue: null,
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    expect(scheduleFor(asset, 4)).toHaveLength(60);
    expect(depreciationSourceId(asset.id, isoDate('2026-04-01'))).toBe(`${asset.id}:2026-04-01`);
    const disposed = disposeAsset(asset, {
      at: isoDate('2027-01-01'),
      value: money.inr(10_000),
      now: new Date(),
    });
    expect(disposed.ok && disposed.value.status).toBe('disposed');
    if (!disposed.ok) return;
    const twice = disposeAsset(disposed.value, {
      at: isoDate('2027-01-02'),
      value: money.zero(),
      now: new Date(),
    });
    expect(!twice.ok && twice.error.code).toBe('ACCT_FIXED_ASSET_DISPOSED');
    expect(
      disposeAsset(asset, { at: isoDate('2027-01-02'), value: money.inr(-1), now: new Date() }).ok,
    ).toBe(false);
    expect(
      disposeAsset(asset, { at: isoDate('2026-03-31'), value: money.zero(), now: new Date() }).ok,
    ).toBe(false);
  });

  it('disposal books proceeds, removes cost and accumulated depreciation, and the gain or loss', () => {
    const ids = new SequentialIdGenerator('22222222-0000-4000-8000-');
    const asset: FixedAsset = {
      id: ids.next<'FixedAssetId'>(),
      organizationId: WELL_KNOWN.organizationA,
      name: 'Van',
      assetAccountId: ids.next<'AccountId'>(),
      depreciationAccountId: ids.next<'AccountId'>(),
      accumulatedAccountId: ids.next<'AccountId'>(),
      cost: money.inr(5_00_000),
      salvage: money.zero(),
      purchaseDate: isoDate('2026-04-01'),
      method: 'slm',
      lifeYears: 5,
      rateBasisPoints: null,
      status: 'active',
      disposedAt: null,
      disposalValue: null,
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const bank = ids.next<'AccountId'>();
    const gainLoss = ids.next<'AccountId'>();
    const amounts = (
      lines: readonly { accountId: string; debit?: Money | null; credit?: Money | null }[],
    ) =>
      lines.map((l) => [
        l.accountId,
        l.debit?.toMajorString() ?? null,
        l.credit?.toMajorString() ?? null,
      ]);
    const gain = disposalLines({
      asset,
      accumulated: money.inr(1_00_000),
      proceeds: money.inr(4_50_000),
      proceedsAccountId: bank,
      gainLossAccountId: gainLoss,
    });
    expect(gain.ok && amounts(gain.value)).toEqual([
      [bank, '450000.00', null],
      [asset.accumulatedAccountId, '100000.00', null],
      [asset.assetAccountId, null, '500000.00'],
      [gainLoss, null, '50000.00'],
    ]);
    const loss = disposalLines({
      asset,
      accumulated: money.inr(1_00_000),
      proceeds: money.zero(),
      proceedsAccountId: null,
      gainLossAccountId: gainLoss,
    });
    expect(loss.ok && amounts(loss.value)).toEqual([
      [asset.accumulatedAccountId, '100000.00', null],
      [asset.assetAccountId, null, '500000.00'],
      [gainLoss, '400000.00', null],
    ]);
    expect(
      disposalLines({
        asset,
        accumulated: money.zero(),
        proceeds: money.inr(1),
        proceedsAccountId: null,
        gainLossAccountId: gainLoss,
      }).ok,
    ).toBe(false);
    expect(
      disposalLines({
        asset,
        accumulated: money.zero(),
        proceeds: money.inr(-1),
        proceedsAccountId: bank,
        gainLossAccountId: gainLoss,
      }).ok,
    ).toBe(false);
    expect(
      disposalLines({
        asset,
        accumulated: money.inr(5_00_001),
        proceeds: money.zero(),
        proceedsAccountId: null,
        gainLossAccountId: gainLoss,
      }).ok,
    ).toBe(false);
  });
});
