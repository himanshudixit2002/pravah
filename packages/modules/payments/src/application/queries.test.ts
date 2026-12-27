import { describe, expect, it } from 'vitest';
import {
  createPaymentsHarness,
  CUSTOMER_A,
  INVOICE_A,
  ORG_A,
  SHOPPER,
  type PaymentsHarness,
} from '../infrastructure/test-kit';

async function orders(h: PaymentsHarness, count: number) {
  await h.activateCollections();
  h.addInvoice();
  const ids: string[] = [];
  for (let i = 1; i <= count; i += 1) {
    h.clock.advance(1_000);
    const created = await h.module.useCases.createPaymentOrder.execute(
      {
        organizationId: ORG_A,
        flow: 'business_collection',
        referenceType: 'invoice',
        referenceId: INVOICE_A,
        idempotencyKey: `list-order-000${i}`,
        amount: { amount: `${i}000`, currency: 'INR' },
      },
      h.cashier,
    );
    if (!created.ok) throw new Error(created.error.toString());
    ids.push(created.value.payment.id);
  }
  return ids;
}

describe('ListPayments', () => {
  it('pages newest first with a keyset cursor and filters by status', async () => {
    const h = createPaymentsHarness();
    const ids = await orders(h, 3);
    await h.module.useCases.simulateMockPayment.execute(
      { paymentId: ids[0] ?? '', outcome: 'captured' },
      h.cashier,
    );
    const first = await h.module.queries.listPayments.execute(
      { organizationId: ORG_A, limit: 2 },
      h.viewer,
    );
    expect(first.ok && first.value.items.map((p) => p.id)).toEqual([ids[2], ids[1]]);
    const cursor = first.ok ? first.value.nextCursor : null;
    const second = await h.module.queries.listPayments.execute(
      { organizationId: ORG_A, limit: 2, cursor },
      h.viewer,
    );
    expect(second.ok && second.value).toMatchObject({ items: [{ id: ids[0] }], nextCursor: null });
    const captured = await h.module.queries.listPayments.execute(
      { organizationId: ORG_A, status: 'captured' },
      h.viewer,
    );
    expect(captured.ok && captured.value.items.map((p) => p.id)).toEqual([ids[0]]);
    const byCustomer = await h.module.queries.listPayments.execute(
      { organizationId: ORG_A, customerId: CUSTOMER_A },
      h.viewer,
    );
    expect(byCustomer.ok && byCustomer.value.items).toHaveLength(3);
  });

  it('needs a viewer permission in the same organization', async () => {
    const h = createPaymentsHarness();
    const denied = await h.module.queries.listPayments.execute(
      { organizationId: ORG_A },
      h.shopper,
    );
    expect(!denied.ok && denied.error.code).toBe('FORBIDDEN');
    const anonymous = await h.module.queries.listPayments.execute(
      { organizationId: ORG_A },
      { ...h.viewer, actorId: null, permissions: new Set() },
    );
    expect(!anonymous.ok && anonymous.error.code).toBe('UNAUTHENTICATED');
  });
});

describe('customer-side reads', () => {
  it('lists only the signed-in customer payments and shows one payment to its payer', async () => {
    const h = createPaymentsHarness();
    const ids = await orders(h, 2);
    h.module.fakes.store.linkCustomer(CUSTOMER_A, SHOPPER);
    const mine = await h.module.queries.listMyPayments.execute({}, h.shopper);
    expect(mine.ok && mine.value.items.map((p) => p.id).sort()).toEqual([...ids].sort());
    const strangers = await h.module.queries.listMyPayments.execute({}, h.stranger);
    expect(strangers.ok && strangers.value.items).toEqual([]);
    const one = await h.module.queries.getPayment.execute({ paymentId: ids[0] }, h.shopper);
    expect(one.ok && one.value.id).toBe(ids[0]);
    const hidden = await h.module.queries.getPayment.execute({ paymentId: ids[0] }, h.stranger);
    expect(!hidden.ok && hidden.error.code).toBe('PAYMENTS_PAYMENT_NOT_FOUND');
    const unknown = await h.module.queries.getPayment.execute(
      { paymentId: 'eeeeeeee-0000-4000-8000-00000000ffff' },
      h.owner,
    );
    expect(!unknown.ok && unknown.error.code).toBe('PAYMENTS_PAYMENT_NOT_FOUND');
  });
});

describe('admin reads', () => {
  it('lists webhook events for operators only', async () => {
    const h = createPaymentsHarness();
    const ids = await orders(h, 1);
    await h.module.useCases.simulateMockPayment.execute(
      { paymentId: ids[0] ?? '', outcome: 'failed' },
      h.cashier,
    );
    const events = await h.module.queries.listWebhookEvents.execute(
      { status: 'processed' },
      h.admin,
    );
    expect(events.ok && events.value.items).toEqual([
      expect.objectContaining({ eventType: 'payment.failed', signatureValid: true, attempts: 1 }),
    ]);
    const member = await h.module.queries.listWebhookEvents.execute({}, h.owner);
    expect(!member.ok && member.error.code).toBe('FORBIDDEN');
    const platform = await h.module.queries.listSettlements.execute(
      { organizationId: null },
      h.owner,
    );
    expect(!platform.ok && platform.error.code).toBe('FORBIDDEN');
    const own = await h.module.queries.listSettlements.execute({ organizationId: ORG_A }, h.viewer);
    expect(own.ok && own.value.items).toEqual([]);
  });

  it('refuses simulation when it is switched off', async () => {
    const h = createPaymentsHarness({ config: { simulationEnabled: false } });
    const ids = await orders(h, 1);
    const off = await h.module.useCases.simulateMockPayment.execute(
      { paymentId: ids[0], outcome: 'captured' },
      h.cashier,
    );
    expect(!off.ok && off.error.code).toBe('PAYMENTS_SIMULATION_DISABLED');
  });
});
