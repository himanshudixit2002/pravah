import { asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { DEFAULT_LAYOUT } from '../domain/widget-layout';
import { testUuid } from '../infrastructure/testing/events';
import { OTHER_ORG, WORLD_ORG, createTestWorld } from '../infrastructure/testing/world';

describe('DashboardSearchQuery', () => {
  function seeded() {
    const w = createTestWorld();
    w.search.add({
      organizationId: WORLD_ORG,
      kind: 'customer',
      id: testUuid('c0', 1),
      title: 'Rahul Sharma',
      subtitle: '+91••••4321',
    });
    w.search.add({
      organizationId: WORLD_ORG,
      kind: 'product',
      id: testUuid('dd', 1),
      title: 'Masala chai',
      subtitle: 'SKU CHAI-01',
    });
    w.search.add({
      organizationId: WORLD_ORG,
      kind: 'invoice',
      id: testUuid('d1', 1),
      title: 'INV/2026-27/0042',
      subtitle: 'Rahul Sharma',
    });
    w.search.add({
      organizationId: OTHER_ORG,
      kind: 'customer',
      id: testUuid('c0', 9),
      title: 'Rahul Verma',
      subtitle: null,
    });
    return w;
  }

  it('finds the organization’s records, typo-tolerant, best first', async () => {
    const w = seeded();
    const result = await w.module.queries.dashboardSearch.execute({ q: '  rahul  ' }, w.ctx());
    expect(result.ok && result.value.query).toBe('rahul');
    expect(result.ok && result.value.hits.map((h) => h.kind)).toEqual(['invoice', 'customer']);
    const typo = await w.module.queries.dashboardSearch.execute({ q: 'masla chai' }, w.ctx());
    expect(typo.ok && typo.value.hits.map((h) => h.title)).toEqual(['Masala chai']);
  });

  it('only searches kinds the member may view', async () => {
    const w = seeded();
    const cashier = w.ctx({ permissions: ['product.view'] });
    const result = await w.module.queries.dashboardSearch.execute({ q: 'rahul' }, cashier);
    expect(result.ok && result.value.hits).toEqual([]);
    const products = await w.module.queries.dashboardSearch.execute(
      { q: 'chai', kinds: ['product', 'invoice'] },
      cashier,
    );
    expect(products.ok && products.value.hits.map((h) => h.kind)).toEqual(['product']);
    const short = await w.module.queries.dashboardSearch.execute({ q: 'r ' }, w.ctx());
    expect(!short.ok && short.error.code).toBe('REPORTING_SEARCH_QUERY_INVALID');
  });
});

describe('widget layouts', () => {
  it('starts from the default, saves with optimistic concurrency and resets', async () => {
    const w = createTestWorld();
    const initial = await w.module.queries.getWidgetLayout.execute(w.ctx());
    expect(initial.ok && initial.value).toMatchObject({ isDefault: true, version: 0 });
    expect(initial.ok && initial.value.items).toHaveLength(DEFAULT_LAYOUT.length);
    const items = [
      { widgetId: 'sales_trend' as const, x: 0, y: 2, w: 12, h: 4 },
      { widgetId: 'kpi_cards' as const, x: 0, y: 0, w: 12, h: 2 },
    ];
    const saved = await w.module.useCases.saveWidgetLayout.execute(
      { items, expectedVersion: 0 },
      w.ctx(),
    );
    expect(saved.ok && saved.value).toMatchObject({
      isDefault: false,
      version: 1,
      updatedAt: '2026-10-26T06:30:00.000Z',
    });
    expect(saved.ok && saved.value.items.map((i) => i.widgetId)).toEqual([
      'kpi_cards',
      'sales_trend',
    ]);
    const stale = await w.module.useCases.saveWidgetLayout.execute(
      { items, expectedVersion: 0 },
      w.ctx(),
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const reset = await w.module.useCases.resetWidgetLayout.execute(w.ctx());
    expect(reset.ok && reset.value.isDefault).toBe(true);
  });

  it('rejects overlapping widgets and keeps layouts per user', async () => {
    const w = createTestWorld();
    const overlapping = await w.module.useCases.saveWidgetLayout.execute(
      {
        items: [
          { widgetId: 'low_stock', x: 0, y: 0, w: 4, h: 4 },
          { widgetId: 'insights', x: 2, y: 2, w: 4, h: 4 },
        ],
        expectedVersion: 0,
      },
      w.ctx(),
    );
    expect(!overlapping.ok && overlapping.error).toMatchObject({
      code: 'WIDGET_LAYOUT_INVALID',
      details: { reason: 'overlap' },
    });
    await w.module.useCases.saveWidgetLayout.execute(
      { items: [{ widgetId: 'insights', x: 0, y: 0, w: 6, h: 3 }], expectedVersion: 0 },
      w.ctx(),
    );
    const other = await w.module.queries.getWidgetLayout.execute(
      w.ctx({ actorId: asId<'UserId'>(testUuid('u9', 2)) }),
    );
    expect(other.ok && other.value.isDefault).toBe(true);
  });
});

describe('insights', () => {
  it('raises a sales-drop alert against the same weekday of the last four weeks', async () => {
    const w = createTestWorld();
    const e = w.events;
    // Sundays 28 Sep - 19 Oct had ₹1,180 each; Sunday 25 Oct only ₹118.
    const days = ['2026-09-27', '2026-10-04', '2026-10-11', '2026-10-18'];
    await w.deliver(
      ...days.map((d, i) =>
        e.invoiceIssued({ invoiceId: testUuid('d1', i + 1), issuedAt: `${d}T06:30:00.000Z` }),
      ),
      e.invoiceIssued({
        invoiceId: testUuid('d1', 9),
        issuedAt: '2026-10-25T06:30:00.000Z',
        subtotal: 10_000,
        tax: 1_800,
      }),
    );
    const alerts = await w.module.queries.getInsights.execute({}, w.ctx());
    expect(alerts.ok && alerts.value.day).toBe('2026-10-25');
    expect(
      alerts.ok && alerts.value.alerts.map((a) => [a.kind, a.severity, a.metrics.dropBasisPoints]),
    ).toEqual([['sales_drop', 'critical', '9000']]);
  });

  it('answers questions from the read models and admits what it cannot answer', async () => {
    const w = createTestWorld();
    await w.deliver(
      w.events.invoiceIssued({
        invoiceId: testUuid('d1', 1),
        issuedAt: '2026-09-15T06:30:00.000Z',
      }),
      w.events.paymentRecorded(testUuid('d1', 1), 40_000, '2026-10-26T04:00:00.000Z'),
    );
    const best = await w.module.queries.askInsights.execute(
      { question: 'What sold best last month?' },
      w.ctx(),
    );
    expect(best.ok && best.value).toMatchObject({
      kind: 'products',
      question: { intent: 'top_products', rangeLabel: 'last_month' },
    });
    const collected = await w.module.queries.askInsights.execute(
      { question: 'payments received today' },
      w.ctx(),
    );
    expect(collected.ok && collected.value).toMatchObject({
      kind: 'money',
      metric: 'collections',
      amount: { amount: '40000' },
    });
    const owed = await w.module.queries.askInsights.execute(
      { question: 'who owes me money?' },
      w.ctx(),
    );
    expect(owed.ok && owed.value).toMatchObject({
      kind: 'money',
      metric: 'receivables',
      amount: { amount: '0' },
    });
    const joke = await w.module.queries.askInsights.execute(
      { question: 'tell me a joke' },
      w.ctx(),
    );
    expect(joke.ok && joke.value.kind).toBe('unsupported');
    const branch = await w.module.queries.askInsights.execute(
      { question: 'outstanding dues', branchId: testUuid('b0', 1) },
      w.ctx(),
    );
    expect(branch.ok && branch.value.kind).toBe('unsupported');
    const stock = await w.module.queries.askInsights.execute(
      { question: 'what is running low' },
      w.ctx(),
    );
    expect(stock.ok && stock.value).toMatchObject({ kind: 'stock', items: [] });
    const customers = await w.module.queries.askInsights.execute(
      { question: 'top customers this year' },
      w.ctx(),
    );
    expect(customers.ok && customers.value.kind).toBe('customers');
  });
});
