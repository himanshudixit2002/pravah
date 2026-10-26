import { describe, expect, it } from 'vitest';
import { emptyCostMeasures } from './costs';
import { KPI_KEYS, assembleKpiCards, operatingProfit, type KpiInputs, type KpiTotals } from './kpi';
import { emptyMeasures } from './measures';
import { day } from './testing/fixtures';

function totals(
  overrides: Partial<{ total: bigint; collected: bigint; invoices: number }> = {},
): KpiTotals {
  return {
    sales: {
      ...emptyMeasures(),
      invoiceCount: overrides.invoices ?? 4,
      subtotal: 80_000n,
      total: overrides.total ?? 94_400n,
      collected: overrides.collected ?? 50_000n,
    },
    costs: { ...emptyCostMeasures(), expenses: 10_000n, cogs: 30_000n, promoCost: 1_000n },
    newCustomers: 3,
  };
}

function inputs(overrides: Partial<KpiInputs> = {}): KpiInputs {
  return {
    current: totals(),
    previous: totals({ total: 47_200n, collected: 0n, invoices: 2 }),
    series: [
      { day: day('2026-10-25'), netSales: 47_200n, collected: 0n, invoiceCount: 2 },
      { day: day('2026-10-26'), netSales: 47_200n, collected: 50_000n, invoiceCount: 2 },
    ],
    organizationLevel: true,
    receivables: { current: 44_400n, previous: 47_200n },
    payables: { current: 0n, previous: null },
    cash: { current: 500_000n, previous: 400_000n },
    ...overrides,
  };
}

function byKey(cards: ReturnType<typeof assembleKpiCards>) {
  return Object.fromEntries(cards.map((c) => [c.key, c]));
}

describe('assembleKpiCards', () => {
  it('builds every card in display order with comparison and sparkline', () => {
    const cards = assembleKpiCards(inputs());
    expect(cards.map((c) => c.key)).toEqual([...KPI_KEYS]);
    const k = byKey(cards);
    expect(k.sales).toMatchObject({
      value: 94_400n,
      previous: 47_200n,
      deltaBasisPoints: 10_000n,
      direction: 'up',
      sparkline: [47_200n, 47_200n],
      unavailableReason: null,
    });
    expect(k.collections).toMatchObject({
      value: 50_000n,
      deltaBasisPoints: null,
      direction: 'new',
    });
    expect(k.invoices).toMatchObject({
      unit: 'count',
      value: 4n,
      previous: 2n,
      sparkline: [2n, 2n],
    });
    expect(k.expenses?.value).toBe(11_000n);
    expect(k.cashAndBank).toMatchObject({ value: 500_000n, deltaBasisPoints: 2_500n });
    expect(k.receivables).toMatchObject({
      value: 44_400n,
      deltaBasisPoints: -593n,
      direction: 'down',
    });
    expect(k.payables).toMatchObject({ value: 0n, previous: null, deltaBasisPoints: null });
    expect(k.newCustomers).toMatchObject({ value: 3n, direction: 'flat' });
  });

  it('computes operating profit before tax, net of credit notes', () => {
    const sales = {
      ...emptyMeasures(),
      subtotal: 100_000n,
      discount: 5_000n,
      creditNotesTaxable: 5_000n,
    };
    const costs = {
      ...emptyCostMeasures(),
      cogs: 40_000n,
      expenses: 10_000n,
      billExpenses: 2_000n,
      promoCost: 500n,
    };
    expect(operatingProfit(sales, costs)).toBe(37_500n);
    expect(byKey(assembleKpiCards(inputs())).profit?.value).toBe(80_000n - 30_000n - 11_000n);
  });

  it('hides organization-level metrics from branch scopes', () => {
    const k = byKey(
      assembleKpiCards(
        inputs({
          organizationLevel: false,
          current: { ...totals(), costs: null, newCustomers: null },
          previous: { ...totals(), costs: null, newCustomers: null },
        }),
      ),
    );
    for (const key of [
      'expenses',
      'profit',
      'cashAndBank',
      'receivables',
      'payables',
      'newCustomers',
    ]) {
      expect(k[key]).toMatchObject({ value: null, unavailableReason: 'branch_scope' });
    }
    expect(k.sales?.value).toBe(94_400n);
  });

  it('explains missing cash sources and missing snapshots', () => {
    const k = byKey(
      assembleKpiCards(inputs({ cash: null, receivables: { current: null, previous: null } })),
    );
    expect(k.cashAndBank?.unavailableReason).toBe('no_source');
    expect(k.receivables?.unavailableReason).toBe('no_snapshot');
  });
});
