import { type AnyDomainEvent } from '@pravah/events';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { unsafeLocalDate } from '../../domain/local-date';
import { emptyMeasures, type SalesMeasures } from '../../domain/measures';
import { key, type InMemoryReportingDatabase } from '../../infrastructure/in-memory/database';
import { testUuid } from '../../infrastructure/testing/events';
import {
  BRANCH_1,
  WORLD_ORG,
  allSucceeded,
  createTestWorld,
} from '../../infrastructure/testing/world';

const INVOICE = testUuid('d1', 1);
const ORDER = testUuid('0d', 1);
const PRODUCT = testUuid('dd', 1);

function daily(db: InMemoryReportingDatabase, branch: string | null, day: string) {
  return db.dailySales.get(key(WORLD_ORG, branch, day))?.measures ?? emptyMeasures();
}

function isZero(m: SalesMeasures): boolean {
  const amounts = [
    m.subtotal,
    m.discount,
    m.tax,
    m.total,
    m.creditNotes,
    m.creditNotesTaxable,
    m.collected,
    m.refunds,
    m.orderValue,
    ...Object.values(m.collectedByMethod),
  ];
  return m.invoiceCount === 0 && m.orderCount === 0 && amounts.every((amount) => amount === 0n);
}

/**
 * The projection state that must not depend on delivery order. Rows that net to zero are left
 * out: a voided invoice leaves zero rows when it was counted first and none when it never was.
 */
function snapshot(db: InMemoryReportingDatabase): string {
  const sorted = <T>(map: Map<string, T>, keep: (row: T) => boolean = () => true) =>
    [...map.entries()].filter(([, row]) => keep(row)).sort(([a], [b]) => a.localeCompare(b));
  const daily = sorted(db.dailySales, (row) => !isZero(row.measures)).map(([k, row]) => [
    k,
    {
      ...row,
      measures: {
        ...row.measures,
        collectedByMethod: Object.fromEntries(
          Object.entries(row.measures.collectedByMethod)
            .filter(([, amount]) => amount !== 0n)
            .sort(),
        ),
      },
    },
  ]);
  return JSON.stringify(
    {
      daily,
      products: sorted(db.productSales, (row) => row.revenue !== 0n || row.quantityScaled !== 0n),
      customers: sorted(db.customerSales, (row) => row.revenue !== 0n || row.invoiceCount !== 0),
      platform: [...db.platformDays.entries()].sort(([a], [b]) => a.localeCompare(b)),
      facts: sorted(db.invoiceFacts),
      orders: sorted(db.orders),
    },
    (_k, value: unknown) => (typeof value === 'bigint' ? value.toString() : value),
  );
}

describe('InvoiceIssued', () => {
  it('adds the invoice to daily, product, customer and platform read models', async () => {
    const w = createTestWorld();
    expect(allSucceeded(await w.deliver(w.events.invoiceIssued({ invoiceId: INVOICE })))).toBe(
      true,
    );
    expect(daily(w.db, BRANCH_1, '2026-10-20')).toMatchObject({
      invoiceCount: 1,
      subtotal: 100_000n,
      tax: 18_000n,
      total: 118_000n,
    });
    expect(
      w.db.productSales.get(key(WORLD_ORG, BRANCH_1, '2026-10-20', PRODUCT, null)),
    ).toMatchObject({
      quantityScaled: 1_000n,
      revenue: 118_000n,
    });
    expect([...w.db.customerSales.values()]).toEqual([
      expect.objectContaining({ revenue: 118_000n, invoiceCount: 1 }),
    ]);
    expect(w.db.platformDays.get(unsafeLocalDate('2026-10-20'))?.invoices).toBe(1);
  });

  it('buckets by the IST day, not the UTC day', async () => {
    const w = createTestWorld();
    await w.deliver(
      w.events.invoiceIssued({ invoiceId: INVOICE, issuedAt: '2026-10-20T19:00:00.000Z' }),
    );
    expect(daily(w.db, BRANCH_1, '2026-10-21').invoiceCount).toBe(1);
    expect(daily(w.db, BRANCH_1, '2026-10-20').invoiceCount).toBe(0);
  });

  it('counts GMV, invoice volume and activity on the platform day', async () => {
    const w = createTestWorld();
    await w.deliver(
      w.events.invoiceIssued({ invoiceId: INVOICE }),
      w.events.invoiceIssued({ invoiceId: testUuid('d1', 2) }),
    );
    const day = [...w.db.platformDays.values()][0];
    expect(day).toMatchObject({ invoices: 2, gmv: 236_000n, activeOrgs: 1 });
  });

  it('refuses an invoice in another currency than the day already holds', async () => {
    const w = createTestWorld();
    await w.deliver(w.events.invoiceIssued({ invoiceId: INVOICE }));
    const [report] = await w.deliver(
      w.events.invoiceIssued({ invoiceId: testUuid('d1', 2), currency: 'USD' }),
    );
    expect(report?.outcomes[0]).toMatchObject({
      status: 'failed',
      errorCode: 'REPORTING_CURRENCY_MISMATCH',
    });
    expect(daily(w.db, BRANCH_1, '2026-10-20').invoiceCount).toBe(1);
  });
});

describe('re-delivery', () => {
  it('is skipped by processed events and again by the store', async () => {
    const w = createTestWorld();
    const issued = w.events.invoiceIssued({ invoiceId: INVOICE });
    const paid = w.events.paymentRecorded(INVOICE, 50_000);
    await w.deliver(issued, paid);
    const [again] = await w.deliver(issued);
    expect(again?.outcomes[0]?.status).toBe('skipped_duplicate');
    const replayed = await w.redeliver(issued, paid);
    expect(replayed.map((r) => r.outcomes[0]?.status)).toEqual(['handled', 'handled']);
    expect(daily(w.db, BRANCH_1, '2026-10-20').invoiceCount).toBe(1);
    expect(daily(w.db, BRANCH_1, '2026-10-21').collected).toBe(50_000n);
  });
});

describe('InvoiceVoided', () => {
  it('reverses every contribution of the invoice', async () => {
    const w = createTestWorld();
    await w.deliver(
      w.events.invoiceIssued({ invoiceId: INVOICE }),
      w.events.invoiceVoided(INVOICE),
    );
    expect(daily(w.db, BRANCH_1, '2026-10-20')).toMatchObject({
      invoiceCount: 0,
      total: 0n,
      tax: 0n,
    });
    expect([...w.db.productSales.values()][0]?.revenue).toBe(0n);
    expect([...w.db.platformDays.values()][0]).toMatchObject({
      invoices: 0,
      gmv: 0n,
      activeOrgs: 1,
    });
  });

  it('arriving first leaves the invoice uncounted when it is issued later', async () => {
    const w = createTestWorld();
    await w.deliver(
      w.events.invoiceVoided(INVOICE),
      w.events.invoiceIssued({ invoiceId: INVOICE }),
    );
    expect(daily(w.db, BRANCH_1, '2026-10-20').invoiceCount).toBe(0);
    expect(w.db.invoiceFacts.get(INVOICE)).toMatchObject({ voided: true });
  });
});

describe('sales adjustments', () => {
  it('attribute a payment that arrives before its invoice once the branch is known', async () => {
    const w = createTestWorld();
    await w.deliver(w.events.paymentRecorded(INVOICE, 50_000, '2026-10-21T06:30:00.000Z', 'cash'));
    expect(daily(w.db, null, '2026-10-21').collected).toBe(50_000n);
    await w.deliver(w.events.invoiceIssued({ invoiceId: INVOICE }));
    expect(daily(w.db, null, '2026-10-21').collected).toBe(0n);
    expect(daily(w.db, BRANCH_1, '2026-10-21')).toMatchObject({
      collected: 50_000n,
      collectedByMethod: { cash: 50_000n },
    });
    expect(w.db.invoiceFacts.get(INVOICE)?.settled).toBe(50_000n);
  });

  it('record credit notes and refunds at the document branch', async () => {
    const w = createTestWorld();
    await w.deliver(
      w.events.invoiceIssued({ invoiceId: INVOICE }),
      w.events.creditNote(INVOICE, 11_800, 10_000),
      w.events.paymentRefunded({ amount: 2_000, referenceId: INVOICE }),
    );
    expect(daily(w.db, BRANCH_1, '2026-10-22')).toMatchObject({
      creditNotes: 11_800n,
      creditNotesTaxable: 10_000n,
    });
    expect(daily(w.db, BRANCH_1, '2026-10-23').refunds).toBe(2_000n);
  });

  it('leave refunds of storefront checkouts unassigned and net platform volume', async () => {
    const w = createTestWorld();
    await w.deliver(
      w.events.paymentCaptured(10_000, 'business_collection'),
      w.events.paymentRefunded({
        amount: 4_000,
        referenceType: 'storefront_checkout',
        at: '2026-10-21T08:00:00.000Z',
      }),
    );
    expect(daily(w.db, null, '2026-10-21').refunds).toBe(4_000n);
    expect([...w.db.platformDays.values()][0]).toMatchObject({ onlinePayments: 6_000n });
  });

  it('attribute order refunds when the order placement arrives', async () => {
    const w = createTestWorld();
    await w.deliver(
      w.events.paymentRefunded({ amount: 1_500, referenceType: 'order', referenceId: ORDER }),
    );
    await w.deliver(w.events.orderPlaced(ORDER, 25_000));
    expect(daily(w.db, BRANCH_1, '2026-10-23').refunds).toBe(1_500n);
    expect(daily(w.db, BRANCH_1, '2026-10-20')).toMatchObject({
      orderCount: 1,
      orderValue: 25_000n,
    });
  });
});

describe('orders', () => {
  it('converge on the latest status in any order and count once', async () => {
    const w = createTestWorld();
    const placed = w.events.orderPlaced(ORDER, 25_000);
    const packed = w.events.orderStatus(ORDER, 'packed', '2026-10-20T10:00:00.000Z');
    await w.deliver(packed, placed);
    expect(w.db.orders.get(ORDER)).toMatchObject({ status: 'packed' });
    await w.redeliver(placed);
    expect(daily(w.db, BRANCH_1, '2026-10-20').orderCount).toBe(1);
  });
});

describe('delivery order (property)', () => {
  it('any permutation, with duplicates, gives the same read models', async () => {
    const base = createTestWorld();
    const e = base.events;
    const events: AnyDomainEvent[] = [
      e.invoiceIssued({ invoiceId: INVOICE }),
      e.invoiceIssued({ invoiceId: testUuid('d1', 2), branchId: null, customerId: null }),
      e.paymentRecorded(INVOICE, 30_000),
      e.paymentRecorded(testUuid('d1', 2), 5_000),
      e.creditNote(INVOICE, 11_800, 10_000),
      e.invoiceVoided(testUuid('d1', 2)),
      e.orderPlaced(ORDER, 25_000),
      e.orderStatus(ORDER, 'confirmed', '2026-10-20T09:00:00.000Z'),
      e.paymentRefunded({ amount: 1_000, referenceType: 'order', referenceId: ORDER }),
    ];
    const reference = createTestWorld();
    await reference.deliver(...events);
    const expected = snapshot(reference.db);
    await fc.assert(
      fc.asyncProperty(
        fc.shuffledSubarray(events, { minLength: events.length, maxLength: events.length }),
        fc.array(fc.nat({ max: events.length - 1 }), { maxLength: 4 }),
        async (order, repeats) => {
          const w = createTestWorld();
          await w.deliver(...order);
          await w.redeliver(...repeats.flatMap((i) => (order[i] === undefined ? [] : [order[i]])));
          expect(snapshot(w.db)).toBe(expected);
        },
      ),
      { numRuns: 60 },
    );
  });
});
