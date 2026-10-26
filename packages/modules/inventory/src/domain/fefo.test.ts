import fc from 'fast-check';
import { asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { allocate, fefoOrder, type BatchBalance } from './fefo';
import { sumOf } from './scaled';
import { BATCH_EARLY, BATCH_LATE, units } from './testing/fixtures';

const early: BatchBalance = {
  batchId: BATCH_EARLY,
  batchNumber: 'B-01',
  expiryDate: '2026-06-30',
  quantity: units(3),
};
const late: BatchBalance = {
  batchId: BATCH_LATE,
  batchNumber: 'B-02',
  expiryDate: '2026-12-31',
  quantity: units(5),
};
const request = (overrides: Partial<Parameters<typeof allocate>[0]> = {}) => ({
  quantity: units(4),
  batchId: null,
  balances: [late, early],
  unbatched: 0n,
  today: '2026-04-01',
  allowNegative: false,
  ...overrides,
});

describe('FEFO allocation', () => {
  it('drains the batch that expires first, then the next', () => {
    const result = allocate(request());
    expect(result.ok && result.value).toEqual([
      { batchId: BATCH_EARLY, quantity: units(3) },
      { batchId: BATCH_LATE, quantity: units(1) },
    ]);
  });

  it('skips expired batches and takes unbatched stock last', () => {
    const result = allocate(request({ today: '2026-07-01', unbatched: units(2) }));
    expect(result.ok && result.value).toEqual([{ batchId: BATCH_LATE, quantity: units(4) }]);
    const more = allocate(
      request({ today: '2026-07-01', unbatched: units(2), quantity: units(7) }),
    );
    expect(more.ok && more.value).toEqual([
      { batchId: BATCH_LATE, quantity: units(5) },
      { batchId: null, quantity: units(2) },
    ]);
  });

  it('refuses what neither batches nor unbatched stock can cover unless negatives are allowed', () => {
    const refused = allocate(request({ quantity: units(9) }));
    expect(!refused.ok && refused.error.code).toBe('INSUFFICIENT_STOCK');
    const allowed = allocate(request({ quantity: units(9), allowNegative: true }));
    expect(allowed.ok && allowed.value.at(-1)).toEqual({ batchId: null, quantity: units(1) });
  });

  it('takes an explicit batch only when it covers the whole quantity', () => {
    const explicit = allocate(request({ batchId: BATCH_LATE }));
    expect(explicit.ok && explicit.value).toEqual([{ batchId: BATCH_LATE, quantity: units(4) }]);
    const short = allocate(request({ batchId: BATCH_EARLY }));
    expect(!short.ok && short.error.code).toBe('INVENTORY_BATCH_INSUFFICIENT');
    const unknown = allocate(
      request({ batchId: asId<'BatchId'>('dddddddd-0000-4000-8000-0000000000ff') }),
    );
    expect(!unknown.ok && unknown.error.code).toBe('INVENTORY_BATCH_NOT_FOUND');
    const expired = allocate(
      request({ batchId: BATCH_EARLY, quantity: units(1), today: '2027-01-01' }),
    );
    expect(expired.ok).toBe(true);
  });

  it('orders batches without expiry last and breaks ties by number and id', () => {
    const none: BatchBalance = { ...late, expiryDate: null, batchNumber: 'A' };
    expect([none, early].sort(fefoOrder)[0]).toBe(early);
    const twin: BatchBalance = { ...early, batchNumber: 'B-00' };
    expect([early, twin].sort(fefoOrder)[0]).toBe(twin);
    expect(fefoOrder(early, { ...early })).toBe(0);
  });

  it('property: allocations sum to the request, follow expiry order and never use expired lots', () => {
    const balanceArb = fc.record({
      quantity: fc.bigInt({ min: 0n, max: 20_000n }),
      expiry: fc.option(fc.integer({ min: 1, max: 28 }), { nil: null }),
    });
    fc.assert(
      fc.property(
        fc.array(balanceArb, { maxLength: 6 }),
        fc.bigInt({ min: 1n, max: 60_000n }),
        fc.bigInt({ min: 0n, max: 20_000n }),
        (raw, quantity, unbatched) => {
          const balances: BatchBalance[] = raw.map((b, i) => ({
            batchId: asId<'BatchId'>(`dddddddd-0000-4000-8000-0000000001${i}0`),
            batchNumber: `N${i}`,
            expiryDate: b.expiry === null ? null : `2026-02-${String(b.expiry).padStart(2, '0')}`,
            quantity: b.quantity,
          }));
          const result = allocate({
            quantity,
            batchId: null,
            balances,
            unbatched,
            today: '2026-02-10',
            allowNegative: true,
          });
          if (!result.ok) throw new Error('allocation with negatives allowed never fails');
          expect(sumOf(result.value.map((a) => a.quantity))).toBe(quantity);
          const used = result.value.filter((a) => a.batchId !== null);
          for (const a of used) {
            const b = balances.find((x) => x.batchId === a.batchId);
            expect(b?.expiryDate === null || (b?.expiryDate ?? '') >= '2026-02-10').toBe(true);
            expect(a.quantity).toBeLessThanOrEqual(b?.quantity ?? 0n);
          }
          const expiries = used.map(
            (a) => balances.find((x) => x.batchId === a.batchId)?.expiryDate,
          );
          const sorted = [...expiries].sort((x, y) =>
            x === y ? 0 : x === null ? 1 : y === null ? -1 : (x ?? '') < (y ?? '') ? -1 : 1,
          );
          expect(expiries).toEqual(sorted);
        },
      ),
    );
  });
});
