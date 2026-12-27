import { CustomerMerged, PaymentCaptured, PaymentFailed } from '@pravah/events';
import { asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import {
  BILLING_SUBSCRIPTION_A,
  createPaymentsHarness,
  CUSTOMER_A,
  INVOICE_A,
  inr,
  ORG_A,
  type PaymentsHarness,
} from '../infrastructure/test-kit';

async function capture(h: PaymentsHarness, key = 'checkout-transfer-1') {
  const created = await h.module.useCases.createPaymentOrder.execute(
    {
      organizationId: ORG_A,
      flow: 'business_collection',
      referenceType: 'invoice',
      referenceId: INVOICE_A,
      idempotencyKey: key,
    },
    h.cashier,
  );
  if (!created.ok) throw new Error(created.error.toString());
  const paid = await h.module.useCases.simulateMockPayment.execute(
    { paymentId: created.value.payment.id, outcome: 'captured' },
    h.cashier,
  );
  if (!paid.ok) throw new Error(paid.error.toString());
  return paid.value.payment;
}

async function feed(
  h: PaymentsHarness,
  webhook: { ok: boolean; value?: { rawBody: string; signature: string; eventId: string } },
) {
  if (!webhook.ok || webhook.value === undefined) throw new Error('simulation failed');
  return h.module.useCases.handleWebhook.execute(
    {
      provider: 'mock',
      rawBody: webhook.value.rawBody,
      signature: webhook.value.signature,
      eventId: webhook.value.eventId,
    },
    h.service,
  );
}

describe('Route transfers', () => {
  it('moves a captured collection less the platform fee to the linked account, once', async () => {
    const h = createPaymentsHarness({ config: { platformFeeBasisPoints: 100n } });
    await h.activateCollections();
    h.addInvoice();
    const payment = await capture(h);
    const handler = h.module.handlers.find((x) => x.name === 'payments.route-transfer');
    const event = h.bus.published.find((e) => e.name === 'PaymentCaptured');
    if (!handler || !event) throw new Error('missing handler or event');
    expect((await handler.handle(event, { logger: h.logger, attempt: 1 })).ok).toBe(true);
    expect((await handler.handle(event, { logger: h.logger, attempt: 2 })).ok).toBe(true);
    const transfers = [...h.module.fakes.store.transfers.values()];
    expect(transfers).toHaveLength(1);
    expect(transfers[0]).toMatchObject({
      status: 'processed',
      linkedAccountId: 'acc_mock_000001',
      paymentId: payment.id,
    });
    expect(transfers[0]?.amount.equals(inr(116_820))).toBe(true);
    expect(transfers[0]?.platformFee.equals(inr(1_180))).toBe(true);
    const reversed = await feed(
      h,
      (await h.module.mock?.simulator.transfer(
        transfers[0]?.gatewayTransferId ?? '',
        'reversed',
      )) ?? { ok: false },
    );
    expect(reversed.ok && reversed.value.status).toBe('processed');
    expect([...h.module.fakes.store.transfers.values()][0]?.status).toBe('reversed');
  });

  it('skips platform billing and refuses payments that are not captured Route collections', async () => {
    const h = createPaymentsHarness();
    await h.activateCollections();
    h.addInvoice();
    const created = await h.module.useCases.createPaymentOrder.execute(
      {
        organizationId: ORG_A,
        flow: 'business_collection',
        referenceType: 'invoice',
        referenceId: INVOICE_A,
        idempotencyKey: 'not-captured-01',
      },
      h.cashier,
    );
    if (!created.ok) throw new Error(created.error.toString());
    const early = await h.module.useCases.createRouteTransfer.execute(
      { paymentId: created.value.payment.id },
      h.service,
    );
    expect(!early.ok && early.error.code).toBe('PAYMENTS_TRANSFER_NOT_APPLICABLE');
    const member = await h.module.useCases.createRouteTransfer.execute(
      { paymentId: created.value.payment.id },
      h.owner,
    );
    expect(!member.ok && member.error.code).toBe('FORBIDDEN');
  });
});

describe('platform billing autopay', () => {
  const start = {
    organizationId: ORG_A,
    billingSubscriptionId: BILLING_SUBSCRIPTION_A,
    gatewayPlanId: 'plan_growth_monthly',
    amount: { amount: '117882', currency: 'INR' },
    totalCount: 12,
  };

  it('starts a mandate once, settles charges as platform PaymentCaptured and signals dunning on halt', async () => {
    const h = createPaymentsHarness();
    const started = await h.module.useCases.startBillingAutopay.execute(start, h.owner);
    expect(started.ok && started.value).toMatchObject({
      status: 'created',
      gatewaySubscriptionId: 'sub_mock_000001',
    });
    const twice = await h.module.useCases.startBillingAutopay.execute(start, h.owner);
    expect(!twice.ok && twice.error.code).toBe('PAYMENTS_AUTOPAY_ALREADY_ACTIVE');
    const simulator = h.module.mock?.simulator;
    if (!simulator) throw new Error('mock expected');
    const charged = await feed(
      h,
      await simulator.chargeSubscription('sub_mock_000001', inr(117_882)),
    );
    expect(charged.ok && charged.value.status).toBe('processed');
    expect(PaymentCaptured.schema.parse(h.published('PaymentCaptured')[0])).toMatchObject({
      flow: 'platform_billing',
      referenceType: 'subscription',
      referenceId: BILLING_SUBSCRIPTION_A,
      customerId: null,
    });
    const halted = await feed(h, await simulator.subscriptionStatus('sub_mock_000001', 'halted'));
    expect(halted.ok && halted.value.status).toBe('processed');
    expect(PaymentFailed.schema.parse(h.published('PaymentFailed')[0])).toMatchObject({
      flow: 'platform_billing',
      referenceType: 'subscription',
      reason: 'autopay halted',
    });
    const autopay = await h.module.queries.getBillingAutopay.execute(
      { organizationId: ORG_A },
      h.owner,
    );
    expect(autopay.ok && autopay.value?.status).toBe('halted');
  });

  it('cancels a live mandate and refuses when there is none', async () => {
    const h = createPaymentsHarness();
    const none = await h.module.useCases.cancelBillingAutopay.execute(
      { organizationId: ORG_A },
      h.owner,
    );
    expect(!none.ok && none.error.code).toBe('PAYMENTS_AUTOPAY_NOT_FOUND');
    await h.module.useCases.startBillingAutopay.execute(start, h.owner);
    const cancelled = await h.module.useCases.cancelBillingAutopay.execute(
      { organizationId: ORG_A, atCycleEnd: false },
      h.owner,
    );
    expect(cancelled.ok && cancelled.value).toMatchObject({
      status: 'cancelled',
      cancelledAt: '2026-04-01T09:00:00.000Z',
    });
    const cashier = await h.module.useCases.startBillingAutopay.execute(start, h.cashier);
    expect(!cashier.ok && cashier.error.code).toBe('FORBIDDEN');
  });
});

describe('CustomerMerged (ADR-0075)', () => {
  it('moves the losers payments to the survivor, idempotently', async () => {
    const h = createPaymentsHarness();
    await h.activateCollections();
    h.addInvoice();
    const payment = await capture(h);
    const survivor = asId<'CustomerId'>('cccccccc-0000-4000-8000-000000000099');
    const handler = h.module.handlers.find((x) => x.event === 'CustomerMerged');
    if (!handler) throw new Error('missing handler');
    const event = CustomerMerged.create(
      { organizationId: ORG_A, survivorCustomerId: survivor, mergedCustomerIds: [CUSTOMER_A] },
      {
        id: 'ffffffff-0000-4000-8000-000000000201',
        occurredAt: new Date('2026-04-02T00:00:00Z'),
        organizationId: ORG_A,
      },
    );
    expect((await handler.handle(event, { logger: h.logger, attempt: 1 })).ok).toBe(true);
    expect(h.module.fakes.store.payments.get(asId(payment.id))?.props.customerId).toBe(survivor);
    expect((await handler.handle(event, { logger: h.logger, attempt: 2 })).ok).toBe(true);
  });
});
