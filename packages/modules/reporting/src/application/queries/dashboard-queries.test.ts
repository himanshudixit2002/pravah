import { Money } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { unsafeLocalDate } from '../../domain/local-date';
import { testUuid } from '../../infrastructure/testing/events';
import {
  BRANCH_1,
  BRANCH_2,
  OTHER_ORG,
  WORLD_ORG,
  createTestWorld,
  type TestWorld,
} from '../../infrastructure/testing/world';

const INVOICE = (n: number) => testUuid('d1', n);
const PRODUCT_A = testUuid('dd', 1);
const PRODUCT_B = testUuid('dd', 2);

/** Two branches over two weeks: this week (MTD/7d) and the week before. */
async function salesWorld(): Promise<TestWorld> {
  const w = createTestWorld();
  const e = w.events;
  await w.deliver(
    e.invoiceIssued({
      invoiceId: INVOICE(1),
      issuedAt: '2026-10-25T06:30:00.000Z',
      lines: [{ productId: PRODUCT_A, quantity: 2_000, total: 118_000 }],
    }),
    e.invoiceIssued({
      invoiceId: INVOICE(2),
      branchId: BRANCH_2,
      issuedAt: '2026-10-26T05:00:00.000Z',
      subtotal: 50_000,
      tax: 9_000,
      lines: [{ productId: PRODUCT_B, quantity: 1_000, total: 59_000 }],
    }),
    e.invoiceIssued({
      invoiceId: INVOICE(3),
      issuedAt: '2026-10-15T06:30:00.000Z',
      customerId: testUuid('c0', 2),
    }),
    e.paymentRecorded(INVOICE(1), 100_000, '2026-10-26T04:00:00.000Z'),
    e.expense(20_000, 3_600, '2026-10-24T06:30:00.000Z'),
    e.inventoryIssued(30_000, 'invoice', '2026-10-25T06:30:00.000Z'),
    e.customerCreated(testUuid('c0', 1), '2026-10-24T06:30:00.000Z'),
  );
  return w;
}

describe('GetDashboardKpisQuery', () => {
  it('compares the period with the previous one, card by card', async () => {
    const w = await salesWorld();
    const result = await w.module.queries.getDashboardKpis.execute({ period: '7d' }, w.ctx());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const cards = Object.fromEntries(result.value.cards.map((c) => [c.key, c]));
    expect(result.value.current).toEqual({ from: '2026-10-20', to: '2026-10-26' });
    expect(cards.sales).toMatchObject({
      value: '177000',
      previous: '118000',
      deltaBasisPoints: '5000',
      direction: 'up',
      currency: 'INR',
    });
    expect(cards.sales?.sparkline).toEqual(['0', '0', '0', '0', '0', '118000', '59000']);
    expect(cards.collections).toMatchObject({
      value: '100000',
      previous: '0',
      direction: 'new',
      deltaBasisPoints: null,
    });
    expect(cards.invoices).toMatchObject({ value: '2', previous: '1', currency: null });
    expect(cards.expenses).toMatchObject({ value: '20000' });
    expect(cards.profit).toMatchObject({ value: String(150_000 - 30_000 - 20_000) });
    expect(cards.newCustomers).toMatchObject({ value: '1' });
    expect(cards.cashAndBank).toMatchObject({ value: null, unavailableReason: 'no_snapshot' });
    expect(cards.receivables).toMatchObject({ unavailableReason: 'no_snapshot' });
  });

  it('reads balances from the ageing snapshots and the cash position source', async () => {
    const w = await salesWorld();
    w.cash.set(WORLD_ORG, unsafeLocalDate('2026-10-19'), Money.of(400_000, 'INR'));
    w.cash.set(WORLD_ORG, unsafeLocalDate('2026-10-26'), Money.of(500_000, 'INR'));
    await w.module.useCases.snapshotAging.execute(
      { day: unsafeLocalDate('2026-10-19') },
      w.service(),
    );
    await w.module.useCases.snapshotAging.execute({}, w.service());
    const result = await w.module.queries.getDashboardKpis.execute({ period: '7d' }, w.ctx());
    const cards = result.ok ? Object.fromEntries(result.value.cards.map((c) => [c.key, c])) : {};
    expect(cards.cashAndBank).toMatchObject({
      value: '500000',
      previous: '400000',
      deltaBasisPoints: '2500',
    });
    expect(cards.receivables).toMatchObject({
      value: String(118_000 * 2 + 59_000 - 100_000),
      previous: '118000',
    });
    expect(cards.payables).toMatchObject({ unavailableReason: 'no_snapshot' });
  });

  it('says when no cash source is wired', async () => {
    const w = createTestWorld({ cashPosition: null });
    const result = await w.module.queries.getDashboardKpis.execute({ period: 'today' }, w.ctx());
    const cash = result.ok ? result.value.cards.find((c) => c.key === 'cashAndBank') : undefined;
    expect(cash?.unavailableReason).toBe('no_source');
  });

  it('scopes to a branch and hides organization-level metrics', async () => {
    const w = await salesWorld();
    const result = await w.module.queries.getDashboardKpis.execute(
      { period: '7d', branchId: BRANCH_2 },
      w.ctx(),
    );
    const cards = result.ok ? Object.fromEntries(result.value.cards.map((c) => [c.key, c])) : {};
    expect(cards.sales?.value).toBe('59000');
    expect(cards.expenses?.unavailableReason).toBe('branch_scope');
    const restricted = w.ctx({ permissions: ['report.view'], branchIds: [BRANCH_1] });
    const own = await w.module.queries.getDashboardKpis.execute({ period: '7d' }, restricted);
    expect(own.ok && own.value.cards.find((c) => c.key === 'sales')?.value).toBe('118000');
    const denied = await w.module.queries.getDashboardKpis.execute(
      { period: '7d', branchId: BRANCH_2 },
      restricted,
    );
    expect(!denied.ok && denied.error.code).toBe('FORBIDDEN');
  });

  it('needs report.view and validates the period', async () => {
    const w = createTestWorld();
    const denied = await w.module.queries.getDashboardKpis.execute(
      { period: '7d' },
      w.ctx({ permissions: ['invoice.view'] }),
    );
    expect(!denied.ok && denied.error.code).toBe('FORBIDDEN');
    const anonymous = await w.module.queries.getDashboardKpis.execute(
      { period: '7d' },
      w.ctx({ actorId: null }),
    );
    expect(!anonymous.ok && anonymous.error.code).toBe('UNAUTHENTICATED');
    const invalid = await w.module.queries.getDashboardKpis.execute(
      { period: 'week' as never },
      w.ctx(),
    );
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION_FAILED');
  });
});

describe('sales trend and rankings', () => {
  it('returns daily and weekly buckets with zero days filled in', async () => {
    const w = await salesWorld();
    const daily = await w.module.queries.getSalesTrend.execute(
      { from: '2026-10-24', to: '2026-10-26' },
      w.ctx(),
    );
    expect(
      daily.ok && daily.value.points.map((p) => [p.start, p.netSales.amount, p.invoiceCount]),
    ).toEqual([
      ['2026-10-24', '0', 0],
      ['2026-10-25', '118000', 1],
      ['2026-10-26', '59000', 1],
    ]);
    const weekly = await w.module.queries.getSalesTrend.execute(
      { from: '2026-10-14', to: '2026-10-26', granularity: 'week' },
      w.ctx(),
    );
    expect(weekly.ok && weekly.value.points.map((p) => [p.start, p.netSales.amount])).toEqual([
      ['2026-10-14', '118000'],
      ['2026-10-19', '118000'],
      ['2026-10-26', '59000'],
    ]);
    const partial = await w.module.queries.getSalesTrend.execute({ from: '2026-10-24' }, w.ctx());
    expect(!partial.ok && partial.error.code).toBe('REPORTING_RANGE_INVALID');
  });

  it('reads past months from the monthly view, which changes only on refresh', async () => {
    const w = await salesWorld();
    await w.deliver(
      w.events.invoiceIssued({ invoiceId: INVOICE(9), issuedAt: '2026-09-10T06:30:00.000Z' }),
    );
    const query = { from: '2026-09-01', to: '2026-10-26', granularity: 'month' as const };
    const before = await w.module.queries.getSalesTrend.execute(query, w.ctx());
    expect(before.ok && before.value.points.map((p) => p.netSales.amount)).toEqual(['0', '295000']);
    await w.module.useCases.refreshReadModels.execute({}, w.service());
    const after = await w.module.queries.getSalesTrend.execute(query, w.ctx());
    expect(after.ok && after.value.points.map((p) => p.netSales.amount)).toEqual([
      '118000',
      '295000',
    ]);
  });

  it('ranks products and customers with their share of the total', async () => {
    const w = await salesWorld();
    const products = await w.module.queries.getTopProducts.execute(
      { period: '30d', limit: 1 },
      w.ctx(),
    );
    expect(products.ok && products.value.total.amount).toBe('295000');
    expect(products.ok && products.value.items).toEqual([
      // INV3's default line sells product A too.
      expect.objectContaining({
        productId: PRODUCT_A,
        revenue: { amount: '236000', currency: 'INR' },
        quantity: { scaled: '3000', unit: 'pcs' },
        shareBasisPoints: '8000',
      }),
    ]);
    const customers = await w.module.queries.getTopCustomers.execute({ period: '30d' }, w.ctx());
    expect(
      customers.ok && customers.value.items.map((c) => [c.customerId, c.invoiceCount]),
    ).toEqual([
      [testUuid('c0', 1), 2],
      [testUuid('c0', 2), 1],
    ]);
  });
});

describe('lists, tasks and analytics', () => {
  it('lists low stock, active campaigns and upcoming draws', async () => {
    const w = createTestWorld();
    const campaign = testUuid('ca', 1);
    await w.deliver(
      w.events.stockLow(PRODUCT_A, 0, 5_000, '2026-10-25T06:30:00.000Z'),
      w.events.stockLow(PRODUCT_B, 3_000, 5_000, '2026-10-25T06:30:00.000Z'),
      w.events.campaignActivated(campaign),
      w.events.voucherIssued(campaign, testUuid('c0', 1)),
      w.events.drawScheduled(testUuid('dr', 1), campaign, '2026-11-01T12:00:00.000Z'),
      w.events.drawScheduled(testUuid('dr', 2), campaign, '2026-10-01T12:00:00.000Z'),
    );
    const low = await w.module.queries.getLowStock.execute({}, w.ctx());
    expect(low.ok && low.value.items.map((i) => [i.productId, i.stockOut])).toEqual([
      [PRODUCT_A, true],
      [PRODUCT_B, false],
    ]);
    const campaigns = await w.module.queries.getActiveCampaignsSummary.execute({}, w.ctx());
    expect(campaigns.ok && campaigns.value.items).toEqual([
      expect.objectContaining({ campaignId: campaign, issued: 1, status: 'active' }),
    ]);
    const draws = await w.module.queries.getUpcomingDraws.execute({}, w.ctx());
    expect(draws.ok && draws.value.items.map((d) => d.drawId)).toEqual([testUuid('dr', 1)]);
  });

  it('collects tasks and yesterday’s alerts', async () => {
    const w = createTestWorld();
    const order = testUuid('0d', 1);
    await w.deliver(
      w.events.orderPlaced(order, 25_000),
      w.events.orderPlaced(testUuid('0d', 2), 10_000),
      w.events.orderStatus(testUuid('0d', 2), 'packed', '2026-10-21T00:00:00.000Z'),
      w.events.claimSubmitted(testUuid('cl', 1), null, true),
      w.events.stockLow(PRODUCT_A, 0, 5_000, '2026-10-25T06:30:00.000Z'),
    );
    const result = await w.module.queries.getTasksAndAlerts.execute({}, w.ctx());
    expect(
      result.ok && Object.fromEntries(result.value.tasks.map((t) => [t.kind, t.count])),
    ).toEqual({
      orders_to_confirm: 1,
      orders_to_fulfil: 1,
      claims_to_review: 1,
      low_stock: 1,
      stock_out: 1,
    });
    expect(result.ok && result.value.alerts.map((a) => a.kind)).toEqual(['stock_out']);
  });

  it('computes campaign analytics live: attribution, new versus returning, branches', async () => {
    const w = createTestWorld();
    const campaign = testUuid('ca', 1);
    await w.deliver(
      w.events.customerCreated(testUuid('c0', 1), '2026-10-05T00:00:00.000Z'),
      w.events.customerCreated(testUuid('c0', 2), '2026-09-01T00:00:00.000Z'),
      w.events.campaignActivated(campaign),
      w.events.voucherIssued(campaign, testUuid('c0', 1)),
      w.events.voucherIssued(campaign, testUuid('c0', 2)),
      w.events.voucherRedeemed(campaign, testUuid('c0', 1), { invoiceId: INVOICE(1) }),
      w.events.invoiceIssued({ invoiceId: INVOICE(1) }),
    );
    const result = await w.module.queries.getCampaignAnalytics.execute(
      { campaignId: campaign },
      w.ctx(),
    );
    expect(result.ok && result.value).toMatchObject({
      redemptionRateBasisPoints: '5000',
      rewardCost: { amount: '5000' },
      attributedRevenue: { amount: '118000' },
      roiBasisPoints: '226000',
      newCustomers: 1,
      returningCustomers: 1,
      byBranch: [{ branchId: BRANCH_1, redeemed: 1 }],
    });
    const missing = await w.module.queries.getCampaignAnalytics.execute(
      { campaignId: testUuid('ca', 9) },
      w.ctx(),
    );
    expect(!missing.ok && missing.error.code).toBe('REPORTING_CAMPAIGN_NOT_FOUND');
  });
});

describe('GetPlatformAnalyticsQuery', () => {
  it('is for platform admins and counts distinct active organizations', async () => {
    const w = createTestWorld();
    await w.deliver(
      w.events.invoiceIssued({ invoiceId: INVOICE(1), issuedAt: '2026-10-20T06:30:00.000Z' }),
      w.events.invoiceIssued({ invoiceId: INVOICE(2), issuedAt: '2026-10-21T06:30:00.000Z' }),
      w.otherEvents.invoiceIssued({ invoiceId: INVOICE(3), issuedAt: '2026-10-21T06:30:00.000Z' }),
      w.events.subscriptionChanged('growth', 'active', '2026-10-01T00:00:00.000Z'),
      w.otherEvents.subscriptionChanged('pro', 'trialing', '2026-10-01T00:00:00.000Z'),
    );
    const denied = await w.module.queries.getPlatformAnalytics.execute(
      { from: '2026-10-20', to: '2026-10-21' },
      w.ctx(),
    );
    expect(!denied.ok && denied.error.code).toBe('FORBIDDEN');
    const admin = w.ctx({ organizationId: null, permissions: [], isPlatformAdmin: true });
    const result = await w.module.queries.getPlatformAnalytics.execute(
      { from: '2026-10-20', to: '2026-10-21' },
      admin,
    );
    expect(result.ok && result.value).toMatchObject({
      activeOrganizations: 2,
      currentMrr: { amount: '99900' },
      payingSubscriptions: 1,
      totals: { invoices: 3, gmv: { amount: '354000' } },
    });
    expect(result.ok && result.value.days.map((d) => d.activeOrgs)).toEqual([1, 2]);
    const tooLong = await w.module.queries.getPlatformAnalytics.execute(
      { from: '2025-01-01', to: '2026-10-21' },
      admin,
    );
    expect(!tooLong.ok && tooLong.error.code).toBe('REPORTING_RANGE_INVALID');
    expect(OTHER_ORG).not.toBe(WORLD_ORG);
  });
});
