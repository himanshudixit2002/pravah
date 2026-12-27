import { type InvoiceSummary, type OrderSummary } from '../data/purchases';
import { DAY, iso, ORG_A } from '../testing/fixtures';
import { mergePurchases } from './timeline';

function invoice(id: string, issuedAt: string, orderId: string | null = null): InvoiceSummary {
  return {
    id,
    organizationId: ORG_A,
    businessName: 'Chai Point',
    businessSlug: 'chai-point',
    number: `INV-${id}`,
    status: 'paid',
    issuedAt,
    dueAt: null,
    total: { amount: '1000', currency: 'INR' },
    paid: { amount: '1000', currency: 'INR' },
    orderId,
  };
}

function order(id: string, placedAt: string): OrderSummary {
  return {
    id,
    organizationId: ORG_A,
    businessName: 'Chai Point',
    businessSlug: 'chai-point',
    number: `ORD-${id}`,
    status: 'delivered',
    placedAt,
    total: { amount: '1000', currency: 'INR' },
    itemCount: 1,
    fulfilmentMethod: 'own_delivery',
    courierName: null,
    paymentMode: 'pay_on_delivery',
    paymentStatus: 'paid',
  };
}

describe('mergePurchases', () => {
  it('interleaves bills and orders newest first', () => {
    const merged = mergePurchases(
      { items: [invoice('i1', iso(-DAY)), invoice('i2', iso(-4 * DAY))], hasMore: false },
      { items: [order('o1', iso(-2 * DAY)), order('o2', iso(-3 * DAY))], hasMore: false },
    );
    expect(merged.map((entry) => entry.id)).toEqual(['invoice:i1', 'order:o1', 'order:o2', 'invoice:i2']);
  });

  it('holds back entries older than the frontier of a list that has more pages', () => {
    // Orders have more pages after o2 (3 days ago), so a 5-day-old bill could be preceded by an
    // unloaded order: it waits until that page arrives.
    const merged = mergePurchases(
      { items: [invoice('i1', iso(-DAY)), invoice('i2', iso(-5 * DAY))], hasMore: false },
      { items: [order('o1', iso(-2 * DAY)), order('o2', iso(-3 * DAY))], hasMore: true },
    );
    expect(merged.map((entry) => entry.id)).toEqual(['invoice:i1', 'order:o1', 'order:o2']);
  });

  it('uses the latest frontier when both lists have more pages', () => {
    const merged = mergePurchases(
      { items: [invoice('i1', iso(-DAY)), invoice('i2', iso(-2 * DAY))], hasMore: true },
      { items: [order('o1', iso(-DAY / 2)), order('o2', iso(-4 * DAY))], hasMore: true },
    );
    expect(merged.map((entry) => entry.id)).toEqual(['order:o1', 'invoice:i1', 'invoice:i2']);
  });

  it('shows a bill raised for a loaded order only once, on the order', () => {
    const merged = mergePurchases(
      { items: [invoice('i1', iso(-DAY), 'o1'), invoice('i2', iso(-2 * DAY), 'elsewhere')], hasMore: false },
      { items: [order('o1', iso(-3 * DAY))], hasMore: false },
    );
    expect(merged.map((entry) => entry.id)).toEqual(['invoice:i2', 'order:o1']);
  });

  it('is empty when nothing is loaded', () => {
    expect(mergePurchases({ items: [], hasMore: true }, { items: [], hasMore: false })).toEqual([]);
  });
});
