import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { planOutflow } from './outflow';
import { valueOf } from './scaled';
import {
  addIncoming,
  availableOf,
  checkAvailability,
  onHandOf,
  putIn,
  reserve,
  unreserve,
  type StockPosition,
} from './stock-level';
import { BATCH_EARLY, FIXTURE_NOW, aLayerSeed, aPosition, units } from './testing/fixtures';
import { FifoValuation, WeightedAverageValuation, type ValuationPolicy } from './valuation';

const stocked = (
  qty: bigint,
  unitCost = 1000n,
  policy: ValuationPolicy = WeightedAverageValuation,
) =>
  putIn(
    aPosition(),
    { quantity: qty, value: valueOf(unitCost, qty), unitCost, layer: aLayerSeed() },
    policy,
    FIXTURE_NOW,
  ).position;

describe('stock position', () => {
  it('reports on hand and available (on hand less reserved)', () => {
    const position = { ...stocked(units(10)), reserved: units(4) };
    expect(onHandOf(position)).toBe(units(10));
    expect(availableOf(position)).toBe(units(6));
  });

  it('refuses an outflow beyond what is available unless negatives are allowed', () => {
    const position = { ...stocked(units(10)), reserved: units(4) };
    expect(checkAvailability(position, units(6), false).ok).toBe(true);
    const refused = checkAvailability(position, units(7), false);
    expect(!refused.ok && refused.error.code).toBe('INSUFFICIENT_STOCK');
    expect(!refused.ok && refused.error.details).toMatchObject({
      available: '6000',
      requested: '7000',
    });
    expect(checkAvailability(position, units(70), true).ok).toBe(true);
  });

  it('reserves against available stock and releases without going below zero', () => {
    const position = stocked(units(5));
    const held = reserve(position, units(5), false, FIXTURE_NOW);
    expect(held.ok && held.value.reserved).toBe(units(5));
    if (!held.ok) return;
    const again = reserve(held.value, units(1), false, FIXTURE_NOW);
    expect(!again.ok && again.error.code).toBe('INSUFFICIENT_STOCK');
    expect(reserve(held.value, units(1), true, FIXTURE_NOW).ok).toBe(true);
    expect(unreserve(held.value, units(9), FIXTURE_NOW).reserved).toBe(0n);
  });

  it('tracks incoming transfers and never lets them go negative', () => {
    const position = addIncoming(aPosition(), units(3), FIXTURE_NOW);
    expect(position.incoming).toBe(units(3));
    expect(addIncoming(position, -units(5), FIXTURE_NOW).incoming).toBe(0n);
  });
});

describe('planOutflow', () => {
  const base = {
    batchId: null,
    balances: [],
    today: '2026-04-01',
    allowNegative: false,
    policy: FifoValuation,
    catalogCost: null,
    at: FIXTURE_NOW,
  };

  it('checks availability, picks and costs in one plan', () => {
    const position = stocked(units(4), 2500n, FifoValuation);
    const plan = planOutflow({ ...base, position, quantity: units(3) });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.value.cost).toBe(7500n);
    expect(plan.value.unitCost).toBe(2500n);
    expect(plan.value.allocations).toEqual([{ batchId: null, quantity: units(3), cost: 7500n }]);
    expect(onHandOf(plan.value.position)).toBe(units(1));
  });

  it('splits the cost across batches and reports the new batch balances', () => {
    const position = stocked(units(5), 1000n, FifoValuation);
    const plan = planOutflow({
      ...base,
      position,
      quantity: units(4),
      balances: [{ batchId: BATCH_EARLY, batchNumber: 'B1', expiryDate: null, quantity: units(3) }],
    });
    expect(plan.ok && plan.value.allocations).toEqual([
      { batchId: BATCH_EARLY, quantity: units(3), cost: 3000n },
      { batchId: null, quantity: units(1), cost: 1000n },
    ]);
    expect(plan.ok && plan.value.balances).toEqual([
      { batchId: BATCH_EARLY, batchNumber: 'B1', expiryDate: null, quantity: 0n },
    ]);
  });

  it('costs oversold units at the catalog cost when nothing else is known', () => {
    const plan = planOutflow({
      ...base,
      position: aPosition(),
      quantity: units(2),
      allowNegative: true,
      catalogCost: 4000n,
    });
    expect(plan.ok && plan.value.cost).toBe(8000n);
    expect(plan.ok && onHandOf(plan.value.position)).toBe(-units(2));
  });

  it('property: stock never goes negative unless the policy allows it', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            receive: fc.boolean(),
            qty: fc.bigInt({ min: 1n, max: 20_000n }),
            reserved: fc.bigInt({ min: 0n, max: 5_000n }),
          }),
          { maxLength: 25 },
        ),
        fc.boolean(),
        (steps, allowNegative) => {
          let position: StockPosition = aPosition();
          for (const step of steps) {
            if (step.receive) {
              position = putIn(
                position,
                { quantity: step.qty, value: step.qty, unitCost: 1000n, layer: aLayerSeed() },
                WeightedAverageValuation,
                FIXTURE_NOW,
              ).position;
              continue;
            }
            const held = { ...position, reserved: step.reserved };
            const plan = planOutflow({
              ...base,
              policy: WeightedAverageValuation,
              position: held,
              quantity: step.qty,
              allowNegative,
            });
            if (plan.ok) position = { ...plan.value.position, reserved: 0n };
            else expect(plan.error.code).toBe('INSUFFICIENT_STOCK');
            if (!allowNegative) expect(onHandOf(position)).toBeGreaterThanOrEqual(0n);
          }
        },
      ),
    );
  });
});
