import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { planReturn, returnableSlices, type IssuedSlice } from './returns';
import { sumOf } from './scaled';
import { BATCH_EARLY, BATCH_LATE, LOCATION_MAIN, VARIANT_TEA, units } from './testing/fixtures';

const issued: IssuedSlice[] = [
  { batchId: null, locationId: LOCATION_MAIN, quantity: units(2), cost: 2000n },
  { batchId: BATCH_LATE, locationId: LOCATION_MAIN, quantity: units(3), cost: 3300n },
  { batchId: BATCH_EARLY, locationId: LOCATION_MAIN, quantity: units(1), cost: 1000n },
];

describe('returns at original cost', () => {
  it('returns everything still out when no quantity is given', () => {
    const plan = planReturn(VARIANT_TEA, issued, [], null);
    expect(plan.ok && sumOf(plan.value.map((s) => s.quantity))).toBe(units(6));
    expect(plan.ok && sumOf(plan.value.map((s) => s.cost))).toBe(6300n);
    expect(plan.ok && plan.value.map((s) => s.batchId)).toEqual([BATCH_EARLY, BATCH_LATE, null]);
  });

  it('subtracts what earlier returns brought back, batch by batch', () => {
    const open = returnableSlices(issued, [
      { batchId: BATCH_LATE, quantity: units(1), cost: 1100n },
    ]);
    expect(open.find((s) => s.batchId === BATCH_LATE)).toMatchObject({
      quantity: units(2),
      cost: 2200n,
    });
    const plan = planReturn(
      VARIANT_TEA,
      issued,
      [{ batchId: BATCH_EARLY, quantity: units(1), cost: 1000n }],
      units(2),
    );
    expect(plan.ok && plan.value).toEqual([
      { batchId: BATCH_LATE, locationId: LOCATION_MAIN, quantity: units(2), cost: 2200n },
    ]);
  });

  it('refuses to return more than was issued', () => {
    const plan = planReturn(VARIANT_TEA, issued, [], units(7));
    expect(!plan.ok && plan.error.code).toBe('INVENTORY_RETURN_EXCEEDS_ISSUE');
    const nothing = planReturn(VARIANT_TEA, [], [], null);
    expect(nothing.ok && nothing.value).toEqual([]);
  });

  it('property: returned cost never exceeds the issue cost, and a full return matches it', () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 1n, max: 50_000n }),
        fc.bigInt({ min: 0n, max: 5_000_000n }),
        fc.array(fc.bigInt({ min: 1n, max: 10_000n }), { minLength: 1, maxLength: 6 }),
        (quantity, cost, pieces) => {
          const slice: IssuedSlice = { batchId: null, locationId: LOCATION_MAIN, quantity, cost };
          const returned: { batchId: null; quantity: bigint; cost: bigint }[] = [];
          for (const piece of pieces) {
            const plan = planReturn(VARIANT_TEA, [slice], returned, piece);
            if (!plan.ok) {
              expect(plan.error.code).toBe('INVENTORY_RETURN_EXCEEDS_ISSUE');
              continue;
            }
            for (const s of plan.value)
              returned.push({ batchId: null, quantity: s.quantity, cost: s.cost });
          }
          const back = sumOf(returned.map((r) => r.cost));
          expect(back).toBeLessThanOrEqual(cost);
          const rest = planReturn(VARIANT_TEA, [slice], returned, null);
          if (!rest.ok) throw new Error('returning the rest always fits');
          expect(back + sumOf(rest.value.map((s) => s.cost))).toBe(cost);
        },
      ),
    );
  });
});
