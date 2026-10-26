import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { sumOf, unitCostOf, valueOf } from './scaled';
import { aLayerSeed, units } from './testing/fixtures';
import {
  EMPTY_VALUATION,
  FifoValuation,
  WeightedAverageValuation,
  fallbackUnitCost,
  rebaseline,
  valuationPolicy,
  type ValuationPolicy,
  type ValuationState,
} from './valuation';

const receive = (policy: ValuationPolicy, state: ValuationState, qty: bigint, unitCost: bigint) =>
  policy.inflow(state, {
    quantity: qty,
    value: valueOf(unitCost, qty),
    unitCost,
    layer: aLayerSeed(),
  }).state;

describe('weighted average', () => {
  const policy = WeightedAverageValuation;

  it('re-averages the pool on every receipt', () => {
    let state = receive(policy, EMPTY_VALUATION, units(10), 10000n);
    state = receive(policy, state, units(10), 12000n);
    expect(state.onHand).toBe(units(20));
    expect(state.value).toBe(220000n);
    expect(state.averageCost).toBe(11000n);
    expect(state.lastUnitCost).toBe(12000n);
    expect(state.layers).toEqual([]);
  });

  it('issues at the average and keeps the remainder exact', () => {
    let state = receive(policy, EMPTY_VALUATION, units(3), 100n);
    const first = policy.outflow(state, units(1), 0n);
    expect(first.cost).toBe(100n);
    state = first.state;
    const rest = policy.outflow(state, units(2), 0n);
    expect(rest.cost + first.cost).toBe(300n);
    expect(rest.state.value).toBe(0n);
  });

  it('costs a shortfall at the fallback and keeps value at zero below zero', () => {
    const state = receive(policy, EMPTY_VALUATION, units(2), 5000n);
    const out = policy.outflow(state, units(5), 5000n);
    expect(out.coveredQuantity).toBe(units(2));
    expect(out.shortfallQuantity).toBe(units(3));
    expect(out.cost).toBe(25000n);
    expect(out.state.onHand).toBe(-units(3));
    expect(out.state.value).toBe(0n);
    expect(out.state.averageCost).toBe(5000n);
  });

  it('refills negative stock before the receipt adds value', () => {
    const negative = { ...EMPTY_VALUATION, onHand: -units(3), averageCost: 5000n };
    const result = policy.inflow(negative, {
      quantity: units(5),
      value: 30000n,
      unitCost: 6000n,
      layer: aLayerSeed(),
    });
    expect(result.filledQuantity).toBe(units(3));
    expect(result.state.onHand).toBe(units(2));
    expect(result.state.value).toBe(12000n);
    expect(result.state.averageCost).toBe(6000n);
  });
});

describe('FIFO', () => {
  const policy = FifoValuation;

  it('consumes the oldest layer first', () => {
    let state = receive(policy, EMPTY_VALUATION, units(5), 10000n);
    state = receive(policy, state, units(5), 20000n);
    const out = policy.outflow(state, units(7), 0n);
    expect(out.cost).toBe(5n * 10000n + 2n * 20000n);
    expect(out.consumed.map((c) => c.quantity)).toEqual([units(5), units(2)]);
    expect(out.state.layers).toHaveLength(1);
    expect(out.state.layers[0]?.quantityRemaining).toBe(units(3));
    expect(out.state.layers[0]?.valueRemaining).toBe(60000n);
  });

  it('orders layers by receipt time, so a backdated receipt is consumed first', () => {
    const late = aLayerSeed(new Date('2026-05-01T00:00:00Z'));
    const early = aLayerSeed(new Date('2026-01-01T00:00:00Z'));
    let state = policy.inflow(EMPTY_VALUATION, {
      quantity: units(1),
      value: 900n,
      unitCost: 900n,
      layer: late,
    }).state;
    state = policy.inflow(state, {
      quantity: units(1),
      value: 100n,
      unitCost: 100n,
      layer: early,
    }).state;
    expect(policy.outflow(state, units(1), 0n).cost).toBe(100n);
  });

  it('opens no layer for units that only refill negative stock', () => {
    const negative = { ...EMPTY_VALUATION, onHand: -units(2) };
    const result = policy.inflow(negative, {
      quantity: units(2),
      value: 2000n,
      unitCost: 1000n,
      layer: aLayerSeed(),
    });
    expect(result.layer).toBeNull();
    expect(result.state.onHand).toBe(0n);
    expect(result.state.value).toBe(0n);
  });
});

describe('policies and helpers', () => {
  it('picks the policy by method', () => {
    expect(valuationPolicy('fifo')).toBe(FifoValuation);
    expect(valuationPolicy('weighted_average')).toBe(WeightedAverageValuation);
  });

  it('falls back from the average to the last cost to the catalog cost to zero', () => {
    expect(fallbackUnitCost({ ...EMPTY_VALUATION, averageCost: 70n }, 10n)).toBe(70n);
    expect(fallbackUnitCost({ ...EMPTY_VALUATION, lastUnitCost: 60n }, 10n)).toBe(60n);
    expect(fallbackUnitCost(EMPTY_VALUATION, 10n)).toBe(10n);
    expect(fallbackUnitCost(EMPTY_VALUATION, null)).toBe(0n);
  });

  it('rebaselines a position into one FIFO layer and back', () => {
    const state = receive(WeightedAverageValuation, EMPTY_VALUATION, units(4), 2500n);
    const fifo = rebaseline(state, 'fifo', aLayerSeed());
    expect(fifo.layers).toHaveLength(1);
    expect(fifo.layers[0]?.quantityRemaining).toBe(units(4));
    expect(fifo.layers[0]?.valueRemaining).toBe(10000n);
    expect(rebaseline(fifo, 'weighted_average', aLayerSeed()).layers).toEqual([]);
    expect(rebaseline({ ...state, onHand: 0n, value: 0n }, 'fifo', aLayerSeed()).layers).toEqual(
      [],
    );
  });
});

type Step = { kind: 'in'; qty: bigint; cost: bigint } | { kind: 'out'; qty: bigint };

const stepArb: fc.Arbitrary<Step> = fc.oneof(
  fc.record({
    kind: fc.constant('in' as const),
    qty: fc.bigInt({ min: 1n, max: 50_000n }),
    cost: fc.bigInt({ min: 0n, max: 1_000_000n }),
  }),
  fc.record({ kind: fc.constant('out' as const), qty: fc.bigInt({ min: 1n, max: 50_000n }) }),
);

/** Replays steps; outflows are capped at on hand so the run never goes negative. */
function run(policy: ValuationPolicy, steps: readonly Step[]) {
  let state = EMPTY_VALUATION;
  let received = 0n;
  let issued = 0n;
  for (const step of steps) {
    if (step.kind === 'in') {
      const value = valueOf(step.cost, step.qty);
      received += value;
      state = policy.inflow(state, {
        quantity: step.qty,
        value,
        unitCost: step.cost,
        layer: aLayerSeed(),
      }).state;
    } else {
      const qty = step.qty > state.onHand ? state.onHand : step.qty;
      if (qty <= 0n) continue;
      const out = policy.outflow(state, qty, 0n);
      issued += out.cost;
      state = out.state;
    }
  }
  return { state, received, issued };
}

describe('valuation properties', () => {
  for (const policy of [FifoValuation, WeightedAverageValuation]) {
    it(`${policy.method}: issued cost never exceeds received cost, and nothing is lost`, () => {
      fc.assert(
        fc.property(fc.array(stepArb, { maxLength: 30 }), (steps) => {
          const { state, received, issued } = run(policy, steps);
          expect(issued).toBeLessThanOrEqual(received);
          expect(issued + state.value).toBe(received);
          expect(state.value).toBeGreaterThanOrEqual(0n);
          expect(state.onHand).toBeGreaterThanOrEqual(0n);
        }),
      );
    });
  }

  it('FIFO layers always hold exactly the stock on hand and its value', () => {
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 30 }), (steps) => {
        const { state } = run(FifoValuation, steps);
        expect(sumOf(state.layers.map((l) => l.quantityRemaining))).toBe(state.onHand);
        expect(sumOf(state.layers.map((l) => l.valueRemaining))).toBe(state.value);
      }),
    );
  });

  it('FIFO consumes layers strictly oldest first', () => {
    fc.assert(
      fc.property(
        fc.array(fc.bigInt({ min: 1n, max: 9_000n }), { minLength: 1, maxLength: 8 }),
        fc.bigInt({ min: 1n, max: 72_000n }),
        (receipts, wanted) => {
          let state = EMPTY_VALUATION;
          for (const qty of receipts) state = receive(FifoValuation, state, qty, 100n);
          const take = wanted > state.onHand ? state.onHand : wanted;
          const out = FifoValuation.outflow(state, take, 0n);
          const order = state.layers.map((l) => l.id);
          const consumedIds = out.consumed.map((c) => c.layerId);
          expect(consumedIds).toEqual(order.slice(0, consumedIds.length));
          out.consumed.slice(0, -1).forEach((c, i) => {
            expect(c.quantity).toBe(state.layers[i]?.quantityRemaining);
          });
        },
      ),
    );
  });

  it('weighted average equals value over quantity after every receipt', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            qty: fc.bigInt({ min: 1n, max: 9_000n }),
            cost: fc.bigInt({ min: 0n, max: 100_000n }),
          }),
          { minLength: 1, maxLength: 10 },
        ),
        (receipts) => {
          let state = EMPTY_VALUATION;
          for (const r of receipts) {
            state = receive(WeightedAverageValuation, state, r.qty, r.cost);
            expect(state.averageCost).toBe(unitCostOf(state.value, state.onHand));
          }
        },
      ),
    );
  });

  it('both methods cost a complete sell-out at exactly the received value', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            qty: fc.bigInt({ min: 1n, max: 9_000n }),
            cost: fc.bigInt({ min: 0n, max: 100_000n }),
          }),
          { minLength: 1, maxLength: 10 },
        ),
        (receipts) => {
          for (const policy of [FifoValuation, WeightedAverageValuation]) {
            let state = EMPTY_VALUATION;
            let received = 0n;
            for (const r of receipts) {
              received += valueOf(r.cost, r.qty);
              state = receive(policy, state, r.qty, r.cost);
            }
            expect(policy.outflow(state, state.onHand, 0n).cost).toBe(received);
          }
        },
      ),
    );
  });

  it('with negative stock allowed, value stays non-negative and layers match positive stock', () => {
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 30 }), (steps) => {
        for (const policy of [FifoValuation, WeightedAverageValuation]) {
          let state = EMPTY_VALUATION;
          for (const step of steps) {
            state =
              step.kind === 'in'
                ? policy.inflow(state, {
                    quantity: step.qty,
                    value: valueOf(step.cost, step.qty),
                    unitCost: step.cost,
                    layer: aLayerSeed(),
                  }).state
                : policy.outflow(state, step.qty, 100n).state;
            expect(state.value).toBeGreaterThanOrEqual(0n);
            if (state.onHand <= 0n) expect(state.value).toBe(0n);
            if (policy.method === 'fifo') {
              const positive = state.onHand > 0n ? state.onHand : 0n;
              expect(sumOf(state.layers.map((l) => l.quantityRemaining))).toBe(positive);
            }
          }
        }
      }),
    );
  });
});
