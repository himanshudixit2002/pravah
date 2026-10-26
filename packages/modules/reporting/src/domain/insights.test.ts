import { describe, expect, it } from 'vitest';
import {
  DEFAULT_INSIGHT_THRESHOLDS,
  detectSalesDrop,
  detectStockOuts,
  detectUnusualRefundRate,
  type DailyFigures,
} from './insights';
import { addDays, type LocalDate } from './local-date';
import { parseQuestion } from './questions';
import { normalizeSearchQuery, rankHits, type SearchHit } from './search';
import { day } from './testing/fixtures';

const zero: DailyFigures = { netSales: 0n, collected: 0n, refunds: 0n };

function lookup(values: Record<string, Partial<DailyFigures>>) {
  return (d: LocalDate): DailyFigures => ({ ...zero, ...(values[d] ?? {}) });
}

const today = day('2026-10-26');
const weeksBack = (n: number) => addDays(today, -7 * n);

describe('sales drop rule', () => {
  const baseline = {
    [weeksBack(1)]: { netSales: 10_000n },
    [weeksBack(2)]: { netSales: 10_000n },
    [weeksBack(3)]: { netSales: 10_000n },
    [weeksBack(4)]: { netSales: 10_000n },
  };

  it('does not alert at exactly 30% below the same-weekday average', () => {
    expect(
      detectSalesDrop(lookup({ ...baseline, [today]: { netSales: 7_000n } }), today),
    ).toBeNull();
  });

  it('alerts just past 30% and turns critical from 60%', () => {
    const warning = detectSalesDrop(lookup({ ...baseline, [today]: { netSales: 6_999n } }), today);
    expect(warning).toMatchObject({
      kind: 'sales_drop',
      severity: 'warning',
      metrics: { dropBasisPoints: '3001', baselineAverage: '10000' },
    });
    const critical = detectSalesDrop(lookup({ ...baseline, [today]: { netSales: 4_000n } }), today);
    expect(critical?.severity).toBe('critical');
  });

  it('waits for enough baseline days with sales', () => {
    expect(detectSalesDrop(lookup({ [weeksBack(1)]: { netSales: 50_000n } }), today)).toBeNull();
    const two = lookup({
      [weeksBack(1)]: { netSales: 20_000n },
      [weeksBack(3)]: { netSales: 20_000n },
    });
    expect(detectSalesDrop(two, today)?.metrics.baselineAverage).toBe('10000');
  });
});

describe('refund rate rule', () => {
  const window = (refunds: bigint, collected = 200_000n) => ({ [today]: { collected, refunds } });

  it('ignores small volumes and normal rates', () => {
    expect(detectUnusualRefundRate(lookup(window(50_000n, 90_000n)), today)).toBeNull();
    expect(detectUnusualRefundRate(lookup(window(20_000n)), today)).toBeNull();
  });

  it('alerts above 10% without a baseline, critical from 20%', () => {
    expect(detectUnusualRefundRate(lookup(window(20_001n)), today)).toMatchObject({
      severity: 'warning',
      metrics: { rateBasisPoints: '1000', baselineRateBasisPoints: '' },
    });
    expect(detectUnusualRefundRate(lookup(window(30_000n)), today)).toMatchObject({
      severity: 'warning',
      metrics: { rateBasisPoints: '1500' },
    });
    expect(detectUnusualRefundRate(lookup(window(40_000n)), today)?.severity).toBe('critical');
  });

  it('needs twice the baseline rate when the business usually refunds a lot', () => {
    const usual = { [addDays(today, -30)]: { collected: 1_000_000n, refunds: 100_000n } };
    expect(detectUnusualRefundRate(lookup({ ...usual, ...window(30_000n) }), today)).toBeNull();
    expect(
      detectUnusualRefundRate(lookup({ ...usual, ...window(40_000n) }), today)?.metrics
        .baselineRateBasisPoints,
    ).toBe('1000');
  });
});

describe('stock-out rule', () => {
  it('raises one alert for every item at or below zero', () => {
    const hint = (productId: string, estimatedOnHandScaled: bigint) => ({
      productId,
      variantId: null,
      locationId: 'l',
      estimatedOnHandScaled,
    });
    expect(detectStockOuts([hint('p1', 1_000n)], today)).toBeNull();
    expect(detectStockOuts([hint('p1', 0n), hint('p2', -1n), hint('p3', 5n)], today)).toMatchObject(
      {
        severity: 'warning',
        metrics: { count: '2', productIds: 'p1,p2' },
      },
    );
    const many = Array.from({ length: DEFAULT_INSIGHT_THRESHOLDS.stockOutCriticalCount }, (_, i) =>
      hint(`p${i}`, 0n),
    );
    expect(detectStockOuts(many, today)?.severity).toBe('critical');
  });
});

describe('parseQuestion', () => {
  it.each([
    ['What sold best last month?', 'top_products', 'last_month', '2026-09-01', '2026-09-30'],
    ['top 3 selling items this week', 'top_products', 'this_week', '2026-10-26', '2026-10-26'],
    [
      'Who are my best customers this month',
      'top_customers',
      'this_month',
      '2026-10-01',
      '2026-10-26',
    ],
    ['How much did I sell yesterday?', 'sales_total', 'yesterday', '2026-10-25', '2026-10-25'],
    ['payments received today', 'collections_total', 'today', '2026-10-26', '2026-10-26'],
    ['what is running low', 'low_stock', 'last_30_days', '2026-09-27', '2026-10-26'],
    ['who owes me money', 'receivables', 'last_30_days', '2026-09-27', '2026-10-26'],
    ['आज की बिक्री', 'sales_total', 'today', '2026-10-26', '2026-10-26'],
    ['पिछले महीने सबसे ज्यादा बिका', 'top_products', 'last_month', '2026-09-01', '2026-09-30'],
    ['sales last week', 'sales_total', 'last_week', '2026-10-19', '2026-10-25'],
    ['revenue this year', 'sales_total', 'this_year', '2026-04-01', '2026-10-26'],
    ['sales in the past 7 days', 'sales_total', 'last_7_days', '2026-10-20', '2026-10-26'],
    ['tell me a joke', 'unknown', 'last_30_days', '2026-09-27', '2026-10-26'],
  ] as const)('%s', (question, intent, rangeLabel, from, to) => {
    expect(parseQuestion(question, today)).toMatchObject({
      intent,
      rangeLabel,
      range: { from, to },
    });
  });

  it('reads and clamps "top N"', () => {
    expect(parseQuestion('top 3 products', today).limit).toBe(3);
    expect(parseQuestion('top 99 products', today).limit).toBe(20);
    expect(parseQuestion('top 0 products', today).limit).toBe(1);
    expect(parseQuestion('best sellers', today).limit).toBe(5);
  });
});

describe('search queries', () => {
  it('normalises and bounds the query', () => {
    expect(normalizeSearchQuery('  chai   point ')).toEqual({ ok: true, value: 'chai point' });
    expect(normalizeSearchQuery(' a ').ok).toBe(false);
    expect(normalizeSearchQuery('x'.repeat(101)).ok).toBe(false);
  });

  it('ranks by score, then kind, then title', () => {
    const hit = (kind: SearchHit['kind'], title: string, score: number): SearchHit => ({
      kind,
      id: title,
      title,
      subtitle: null,
      score,
    });
    const ranked = rankHits(
      [
        hit('product', 'b', 0.5),
        hit('invoice', 'z', 0.5),
        hit('customer', 'a', 0.9),
        hit('product', 'a', 0.5),
      ],
      3,
    );
    expect(ranked.map((h) => `${h.kind}:${h.title}`)).toEqual([
      'customer:a',
      'invoice:z',
      'product:a',
    ]);
  });
});
