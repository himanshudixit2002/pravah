import { describe, expect, it } from 'vitest';
import { TaxErrors } from './errors';
import { rateScheduleSeed } from './hsn-master-data';
import {
  applyRateUpsert,
  applyRateUpserts,
  compareRateEntries,
  createRateScheduleEntry,
  findEffectiveRate,
  isEffectiveOn,
  rangesOverlap,
  type RateScheduleEntry,
} from './rate-schedule';

const entry = (over: Partial<RateScheduleEntry> = {}): RateScheduleEntry => ({
  id: over.id ?? 'id-1',
  hsnSac: over.hsnSac ?? '0902',
  rateBasisPoints: over.rateBasisPoints ?? 500n,
  cessBasisPoints: over.cessBasisPoints ?? 0n,
  effectiveFrom: over.effectiveFrom ?? '2017-07-01',
  effectiveTo: over.effectiveTo === undefined ? null : over.effectiveTo,
  description: over.description ?? null,
  isService: over.isService ?? false,
});

describe('createRateScheduleEntry', () => {
  it('normalizes the code and defaults', () => {
    const made = createRateScheduleEntry({
      id: 'x',
      hsnSac: '99 83 14',
      rateBasisPoints: 1800n,
      effectiveFrom: '2026-01-01',
    });
    expect(made).toEqual({
      ok: true,
      value: {
        id: 'x',
        hsnSac: '998314',
        rateBasisPoints: 1800n,
        cessBasisPoints: 0n,
        effectiveFrom: '2026-01-01',
        effectiveTo: null,
        description: null,
        isService: true,
      },
    });
  });

  it.each([
    ['bad code', { hsnSac: 'x' }, TaxErrors.InvalidHsn.code],
    ['rate too high', { rateBasisPoints: 20_000n }, TaxErrors.InvalidRate.code],
    ['negative cess', { cessBasisPoints: -1n }, TaxErrors.InvalidRate.code],
    ['bad from', { effectiveFrom: '2026-1-1' }, TaxErrors.InvalidPeriod.code],
    ['bad to', { effectiveTo: 'soon' }, TaxErrors.InvalidPeriod.code],
    [
      'end before start',
      { effectiveFrom: '2026-02-01', effectiveTo: '2026-01-01' },
      TaxErrors.InvalidPeriod.code,
    ],
  ])('rejects %s', (_n, over, code) => {
    const result = createRateScheduleEntry({
      id: 'x',
      hsnSac: '0902',
      rateBasisPoints: 500n,
      effectiveFrom: '2026-01-01',
      ...over,
    });
    expect(!result.ok && result.error.code).toBe(code);
  });
});

describe('findEffectiveRate', () => {
  const seed = rateScheduleSeed();

  it('looks up by date, preferring the longest code prefix', () => {
    expect(findEffectiveRate(seed, '0405', '2025-09-21')?.rateBasisPoints).toBe(1200n);
    expect(findEffectiveRate(seed, '0405', '2025-09-22')?.rateBasisPoints).toBe(500n);
    expect(findEffectiveRate(seed, '04051000', '2026-04-01')?.hsnSac).toBe('0405');
    expect(findEffectiveRate(seed, '04061000', '2026-04-01')?.hsnSac).toBe('040610');
    expect(findEffectiveRate(seed, '0406', '2026-04-01')?.hsnSac).toBe('0406');
    expect(findEffectiveRate(seed, '0405', '2017-06-30')).toBeNull();
    expect(findEffectiveRate(seed, '12345678', '2026-04-01')).toBeNull();
    expect(
      findEffectiveRate(seed, '0405', new Date('2025-09-21T18:29:00.000Z'))?.rateBasisPoints,
    ).toBe(1200n);
    expect(
      findEffectiveRate(seed, '0405', new Date('2025-09-21T18:30:00.000Z'))?.rateBasisPoints,
    ).toBe(500n);
    expect(
      findEffectiveRate(seed, '0405', new Date('2025-09-21T18:30:00.000Z'), 'UTC')?.rateBasisPoints,
    ).toBe(1200n);
  });

  it('prefers the later start on equal code length', () => {
    const a = entry({ id: 'a', effectiveFrom: '2020-01-01', effectiveTo: '2026-12-31' });
    const b = entry({ id: 'b', effectiveFrom: '2026-01-01' });
    expect(findEffectiveRate([a, b], '0902', '2026-06-01')?.id).toBe('b');
    expect(findEffectiveRate([b, a], '0902', '2026-06-01')?.id).toBe('b');
    expect(isEffectiveOn(a, '2026-12-31')).toBe(true);
    expect(isEffectiveOn(a, '2027-01-01')).toBe(false);
  });
});

describe('applyRateUpsert', () => {
  it('closes the open entry and appends the new one', () => {
    const existing = [entry({ id: 'old' })];
    const next = entry({ id: 'new', rateBasisPoints: 1800n, effectiveFrom: '2026-04-01' });
    const result = applyRateUpsert(existing, next, { closePrevious: true });
    expect(result.ok && result.value.entries.map((e) => [e.id, e.effectiveTo])).toEqual([
      ['old', '2026-03-31'],
      ['new', null],
    ]);
    expect(result.ok && result.value.saved).toBe(next);
  });

  it('refuses overlaps when not closing and replaces by id', () => {
    const existing = [entry({ id: 'old' })];
    const clash = applyRateUpsert(existing, entry({ id: 'new', effectiveFrom: '2026-04-01' }), {
      closePrevious: false,
    });
    expect(!clash.ok && clash.error.code).toBe(TaxErrors.RateOverlap.code);
    const replaced = applyRateUpsert(existing, entry({ id: 'old', rateBasisPoints: 1200n }), {
      closePrevious: false,
    });
    expect(replaced.ok && replaced.value.entries).toEqual([
      entry({ id: 'old', rateBasisPoints: 1200n }),
    ]);
    const other = applyRateUpsert(existing, entry({ id: 'x', hsnSac: '0901' }), {
      closePrevious: true,
    });
    expect(other.ok && other.value.entries.map((e) => e.hsnSac)).toEqual(['0901', '0902']);
    expect(rangesOverlap(entry(), entry({ hsnSac: '0901' }))).toBe(false);
    expect(
      rangesOverlap(entry({ effectiveTo: '2020-01-01' }), entry({ effectiveFrom: '2020-01-02' })),
    ).toBe(false);
    expect(
      rangesOverlap(entry({ effectiveTo: '2020-01-01' }), entry({ effectiveFrom: '2020-01-01' })),
    ).toBe(true);
  });

  it('does not close entries that start after the new one', () => {
    const future = entry({ id: 'future', effectiveFrom: '2027-01-01' });
    const result = applyRateUpsert(
      [future],
      entry({ id: 'now', effectiveFrom: '2026-01-01', effectiveTo: '2026-12-31' }),
      {
        closePrevious: true,
      },
    );
    expect(result.ok && result.value.entries.map((e) => e.id)).toEqual(['now', 'future']);
  });
});

describe('applyRateUpserts', () => {
  it('applies a batch in order on a copy and returns every saved entry', () => {
    const existing = [entry({ id: 'old' })];
    const result = applyRateUpserts(
      existing,
      [
        entry({ id: 'a', rateBasisPoints: 1200n, effectiveFrom: '2026-04-01' }),
        entry({ id: 'b', rateBasisPoints: 1800n, effectiveFrom: '2026-10-01' }),
      ],
      { closePrevious: true },
    );
    expect(result.ok && result.value.saved.map((e) => e.id)).toEqual(['a', 'b']);
    expect(result.ok && result.value.entries.map((e) => [e.id, e.effectiveTo])).toEqual([
      ['old', '2026-03-31'],
      ['a', '2026-09-30'],
      ['b', null],
    ]);
    expect(existing).toEqual([entry({ id: 'old' })]);
  });

  it('stops at the first failing entry and reports it', () => {
    const existing = [entry({ id: 'old' })];
    const result = applyRateUpserts(
      existing,
      [entry({ id: 'x', hsnSac: '0901' }), entry({ id: 'clash', effectiveFrom: '2020-01-01' })],
      { closePrevious: false },
    );
    expect(!result.ok && result.error.code).toBe(TaxErrors.RateOverlap.code);
    expect(!result.ok && result.error.details).toMatchObject({
      hsnSac: '0902',
      conflictingId: 'old',
    });
    expect(existing).toEqual([entry({ id: 'old' })]);
  });

  it('orders listings by code, start date and id', () => {
    const sorted = [
      entry({ id: 'b', effectiveFrom: '2020-01-01' }),
      entry({ id: 'a', effectiveFrom: '2020-01-01' }),
      entry({ id: 'c', hsnSac: '0901' }),
    ].sort(compareRateEntries);
    expect(sorted.map((e) => e.id)).toEqual(['c', 'a', 'b']);
  });
});
