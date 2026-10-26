import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { TaxErrors } from '../../domain/errors';
import { type RateScheduleRepository } from '../../domain/ports';
import { type RateScheduleEntry } from '../../domain/rate-schedule';

const entry = (over: Partial<RateScheduleEntry>): RateScheduleEntry => ({
  id: '99999999-9999-4999-8999-999999999991',
  hsnSac: '0902',
  rateBasisPoints: 1200n,
  cessBasisPoints: 0n,
  effectiveFrom: '2027-01-01',
  effectiveTo: null,
  description: 'Tea, revised',
  isService: false,
  ...over,
});

/** Expects the seeded schedule (rateScheduleSeed) behind the adapter and a clock in April 2026. */
export const rateScheduleRepositoryContract: ContractSuite<RateScheduleRepository> = (factory) => {
  it('looks a rate up by date, preferring the longest code prefix', async () => {
    const repo = await factory();
    const before = await repo.rateFor('0405', new Date('2025-09-01T00:00:00.000Z'));
    expect(before.ok && before.value?.rateBasisPoints).toBe(1200n);
    const after = await repo.rateFor('0405', new Date('2026-04-01T00:00:00.000Z'));
    expect(after.ok && after.value?.rateBasisPoints).toBe(500n);
    const deeper = await repo.rateFor('04061000', new Date('2026-04-01T00:00:00.000Z'));
    expect(deeper.ok && deeper.value?.hsnSac).toBe('040610');
    const prefixOnly = await repo.rateFor('04051000', new Date('2026-04-01T00:00:00.000Z'));
    expect(prefixOnly.ok && prefixOnly.value?.hsnSac).toBe('0405');
    const unknown = await repo.rateFor('12345678', new Date('2026-04-01T00:00:00.000Z'));
    expect(unknown).toEqual({ ok: true, value: null });
  });

  it('lists by prefix, by date and without expired rows by default', async () => {
    const repo = await factory();
    const chapter = await repo.list({ hsnSac: '04' });
    expect(chapter.ok && chapter.value.length).toBeGreaterThan(5);
    expect(
      chapter.ok && chapter.value.every((e) => e.hsnSac.startsWith('04') && e.effectiveTo === null),
    ).toBe(true);
    const history = await repo.list({ hsnSac: '0405', includeExpired: true });
    expect(history.ok && history.value.map((e) => e.rateBasisPoints)).toEqual([1200n, 500n]);
    const onDate = await repo.list({
      hsnSac: '0405',
      onDate: new Date('2020-01-01T00:00:00.000Z'),
    });
    expect(onDate.ok && onDate.value.map((e) => e.rateBasisPoints)).toEqual([1200n]);
    const all = await repo.list({});
    expect(all.ok && all.value.length).toBeGreaterThan(150);
  });

  it('upserts with closePrevious, refuses overlaps and replaces by id', async () => {
    const repo = await factory();
    const saved = await repo.upsert(entry({}), { closePrevious: true });
    expect(saved.ok && saved.value.rateBasisPoints).toBe(1200n);
    const history = await repo.list({ hsnSac: '0902', includeExpired: true });
    expect(history.ok && history.value.map((e) => [e.rateBasisPoints, e.effectiveTo])).toEqual([
      [500n, '2026-12-31'],
      [1200n, null],
    ]);
    const current = await repo.rateFor('0902', new Date('2027-06-01T00:00:00.000Z'));
    expect(current.ok && current.value?.rateBasisPoints).toBe(1200n);
    const clash = await repo.upsert(
      entry({ id: '99999999-9999-4999-8999-999999999992', effectiveFrom: '2027-03-01' }),
      { closePrevious: false },
    );
    expect(!clash.ok && clash.error.code).toBe(TaxErrors.RateOverlap.code);
    const replaced = await repo.upsert(entry({ rateBasisPoints: 1800n, description: 'again' }), {
      closePrevious: false,
    });
    expect(replaced.ok && replaced.value).toMatchObject({
      rateBasisPoints: 1800n,
      description: 'again',
      isService: false,
    });
    const after = await repo.list({ hsnSac: '0902', includeExpired: true });
    expect(after.ok && after.value.length).toBe(2);
  });

  it('upserts a batch in order, each entry seeing the ones before it', async () => {
    const repo = await factory();
    const pepper = (id: string, rate: bigint, effectiveFrom: string) =>
      entry({ id, hsnSac: '0904', rateBasisPoints: rate, effectiveFrom, description: 'Pepper' });
    const saved = await repo.upsertMany(
      [
        entry({}),
        pepper('99999999-9999-4999-8999-999999999993', 1200n, '2027-01-01'),
        pepper('99999999-9999-4999-8999-999999999994', 1800n, '2027-07-01'),
      ],
      { closePrevious: true },
    );
    expect(saved.ok && saved.value.map((e) => [e.hsnSac, e.rateBasisPoints])).toEqual([
      ['0902', 1200n],
      ['0904', 1200n],
      ['0904', 1800n],
    ]);
    const history = await repo.list({ hsnSac: '0904', includeExpired: true });
    expect(history.ok && history.value.map((e) => [e.rateBasisPoints, e.effectiveTo])).toEqual([
      [500n, '2026-12-31'],
      [1200n, '2027-06-30'],
      [1800n, null],
    ]);
    expect(await repo.upsertMany([], { closePrevious: true })).toEqual({ ok: true, value: [] });
  });

  it('applies a batch all or nothing: one failing entry keeps the others out', async () => {
    const repo = await factory();
    const before = await repo.list({ includeExpired: true });
    const valid = entry({ id: '99999999-9999-4999-8999-999999999995', hsnSac: '12345678' });
    const failed = await repo.upsertMany(
      [valid, entry({ id: '99999999-9999-4999-8999-999999999996', effectiveFrom: '2026-01-01' })],
      { closePrevious: false },
    );
    expect(!failed.ok && failed.error.code).toBe(TaxErrors.RateOverlap.code);
    expect(await repo.list({ includeExpired: true })).toEqual(before);
    const alone = await repo.upsertMany([valid], { closePrevious: false });
    expect(alone.ok && alone.value.map((e) => e.hsnSac)).toEqual(['12345678']);
  });
};
