import { type DashboardKpisDto, type KpiCardDto, unsafeLocalDate } from '@pravah/reporting';
import { inr } from '../cart/test-fixtures';
import { kpiTiles, taskRows, trendSummary } from './today-model';

function card(overrides: Partial<KpiCardDto> & Pick<KpiCardDto, 'key'>): KpiCardDto {
  return {
    unit: 'money',
    currency: 'INR',
    value: '0',
    previous: '0',
    deltaBasisPoints: '0',
    direction: 'flat',
    sparkline: [],
    unavailableReason: null,
    ...overrides,
  };
}

const kpis: DashboardKpisDto = {
  period: 'today',
  branchId: null,
  currency: 'INR',
  current: { from: unsafeLocalDate('2026-10-26'), to: unsafeLocalDate('2026-10-26') },
  previous: { from: unsafeLocalDate('2026-10-25'), to: unsafeLocalDate('2026-10-25') },
  cards: [
    card({ key: 'sales', value: '12345678', deltaBasisPoints: '1250', direction: 'up' }),
    card({ key: 'collections', value: '9900050', deltaBasisPoints: '-500', direction: 'down' }),
    card({ key: 'invoices', unit: 'count', currency: null, value: '42', direction: 'new' }),
    card({ key: 'receivables', value: null, unavailableReason: 'no_snapshot' }),
  ],
  generatedAt: '2026-10-26T10:00:00.000+05:30',
};

describe('kpiTiles', () => {
  it('shows money in whole rupees with Indian grouping and the change as a fraction', () => {
    const [sales, collections] = kpiTiles(kpis);

    expect(sales).toEqual({
      key: 'sales',
      status: 'ready',
      value: 123457,
      format: { prefix: '₹', fractionDigits: 0, grouping: 'indian' },
      delta: 0.125,
    });
    expect(collections).toMatchObject({ value: 99001, delta: -0.05 });
  });

  it('shows counts as they are and no change for a first day', () => {
    expect(kpiTiles(kpis)[2]).toEqual({
      key: 'invoices',
      status: 'ready',
      value: 42,
      format: { fractionDigits: 0 },
      delta: undefined,
    });
  });

  it('marks cards reporting cannot fill', () => {
    expect(kpiTiles(kpis)[3]).toEqual({
      key: 'receivables',
      status: 'unavailable',
      reason: 'no_snapshot',
    });
    expect(kpiTiles({ ...kpis, cards: [] })[0]).toMatchObject({ status: 'unavailable' });
  });
});

describe('trendSummary', () => {
  it('totals the days and compares the last with the first', () => {
    const summary = trendSummary({
      range: { from: unsafeLocalDate('2026-10-20'), to: unsafeLocalDate('2026-10-26') },
      granularity: 'day',
      currency: 'INR',
      points: ['1000', '1500', '2000'].map((rupees, index) => ({
        start: unsafeLocalDate(`2026-10-2${index}`),
        netSales: inr(rupees).toJSON(),
        collected: inr('0').toJSON(),
        refunds: inr('0').toJSON(),
        invoiceCount: 1,
        orderCount: 0,
      })),
    });

    expect(summary.total).toEqual(inr('4500'));
    expect(summary.change).toBe(1);
    expect(summary.values).toEqual([100000, 150000, 200000]);
  });

  it('has no change to report when the first day had no sales', () => {
    const summary = trendSummary({
      range: { from: unsafeLocalDate('2026-10-25'), to: unsafeLocalDate('2026-10-26') },
      granularity: 'day',
      currency: 'INR',
      points: [],
    });

    expect(summary.change).toBeNull();
    expect(summary.total).toEqual(inr('0'));
  });
});

describe('taskRows', () => {
  it('lists only open tasks, the most urgent first, with where to handle them', () => {
    const rows = taskRows({
      tasks: [
        { kind: 'orders_to_confirm', count: 2 },
        { kind: 'orders_to_fulfil', count: 0 },
        { kind: 'claims_to_review', count: 5 },
        { kind: 'low_stock', count: 3 },
        { kind: 'stock_out', count: 1 },
      ],
      alerts: [],
    });

    expect(rows).toEqual([
      { kind: 'orders_to_confirm', count: 2, route: '/orders' },
      { kind: 'claims_to_review', count: 5, route: '/manage/claims' },
      { kind: 'stock_out', count: 1, route: '/manage/stock' },
      { kind: 'low_stock', count: 3, route: '/manage/stock' },
    ]);
  });
});
