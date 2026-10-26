import { describe, expect, it } from 'vitest';
import {
  addCostMeasures,
  applyBillChange,
  billCostMeasures,
  billOutstanding,
  emptyCostMeasures,
  expenseDelta,
  operatingExpenses,
  type BillChange,
} from './costs';
import {
  deltaApplies,
  estimatedOnHand,
  isLow,
  isStockOut,
  snapshotSupersedes,
  stateFromSnapshot,
  stockItemKey,
  type StockDelta,
  type StockSnapshot,
} from './stock';
import { ORG_A, PRODUCT_1, day } from './testing/fixtures';

const at = (iso: string) => new Date(iso);

describe('cost measures', () => {
  it('split vendor bills into expenses and stock purchases, leaving assets out', () => {
    expect(
      billCostMeasures([
        { kind: 'expense', taxableAmount: 2_000n },
        { kind: 'inventory', taxableAmount: 9_000n },
        { kind: 'asset', taxableAmount: 50_000n },
        { kind: 'expense', taxableAmount: 500n },
      ]),
    ).toEqual({ billExpenses: 2_500n, purchases: 9_000n });
  });

  it('add up and define operating expenses', () => {
    const delta = expenseDelta(ORG_A, day('2026-10-20'), 'INR', { expenses: 1_000n, cogs: 4_000n });
    expect(delta.measures).toEqual({ ...emptyCostMeasures(), expenses: 1_000n, cogs: 4_000n });
    const sum = addCostMeasures(delta.measures, {
      ...emptyCostMeasures(),
      billExpenses: 300n,
      promoCost: 50n,
    });
    expect(operatingExpenses(sum)).toBe(1_350n);
    expect(sum.cogs).toBe(4_000n);
  });
});

describe('vendor bill facts', () => {
  const recorded: BillChange = {
    kind: 'recorded',
    organizationId: ORG_A,
    billId: 'b-1',
    record: {
      vendorId: 'v-1',
      day: day('2026-10-01'),
      dueDay: day('2026-10-31'),
      total: 10_000n,
      currency: 'INR',
    },
  };
  const paid: BillChange = { kind: 'paid', organizationId: ORG_A, billId: 'b-1', amount: 4_000n };

  it('converges whichever arrives first', () => {
    const a = applyBillChange(applyBillChange(null, recorded), paid);
    const b = applyBillChange(applyBillChange(null, paid), recorded);
    expect(a).toEqual(b);
    expect(billOutstanding(a)).toBe(6_000n);
    expect(billOutstanding(applyBillChange(null, paid))).toBe(0n);
    expect(billOutstanding(applyBillChange(a, { ...paid, amount: 9_000n }))).toBe(0n);
  });
});

describe('low stock', () => {
  const item = {
    organizationId: ORG_A,
    locationId: 'loc-1',
    productId: PRODUCT_1,
    variantId: null,
  };
  const snapshot: StockSnapshot = {
    item,
    onHandScaled: 2_000n,
    reorderScaled: 10_000n,
    unit: 'pcs',
    at: at('2026-10-20T10:00:00Z'),
  };
  const before: StockDelta = {
    item,
    deltaScaled: 5_000n,
    unit: 'pcs',
    at: at('2026-10-20T09:00:00Z'),
  };
  const after: StockDelta = {
    item,
    deltaScaled: 6_000n,
    unit: 'pcs',
    at: at('2026-10-20T11:00:00Z'),
  };

  it('counts only the changes after the snapshot', () => {
    const state = stateFromSnapshot(snapshot, [before, after]);
    expect(state.adjustmentScaled).toBe(6_000n);
    expect(estimatedOnHand(state)).toBe(8_000n);
    expect(isLow(state)).toBe(true);
    expect(isLow({ ...state, adjustmentScaled: 8_001n })).toBe(false);
    expect(deltaApplies(state, before)).toBe(false);
    expect(deltaApplies(state, after)).toBe(true);
  });

  it('flags stock-outs and replaces snapshots only with newer ones', () => {
    const state = stateFromSnapshot({ ...snapshot, onHandScaled: -1_000n }, []);
    expect(isStockOut(state)).toBe(true);
    expect(snapshotSupersedes(state, { ...snapshot, at: at('2026-10-20T09:00:00Z') })).toBe(false);
    expect(snapshotSupersedes(state, { ...snapshot, at: at('2026-10-21T09:00:00Z') })).toBe(true);
    expect(snapshotSupersedes(null, snapshot)).toBe(true);
    expect(stockItemKey(item)).toBe(`${ORG_A}|loc-1|${PRODUCT_1}|`);
  });
});
