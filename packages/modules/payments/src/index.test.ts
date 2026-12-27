import { InMemoryEventBus, PaymentCaptured } from '@pravah/events';
import {
  asId,
  createActorContext,
  FixedClock,
  MemoryLogger,
  SequentialIdGenerator,
} from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import {
  createInMemoryPayments,
  CreatePaymentOrderInputSchema,
  HmacSha256WebhookVerifier,
  MODULE_NAME,
  paymentsEnvSchema,
  PaymentErrors,
  paymentStateMachine,
  WebhookInputSchema,
} from './index';

describe('@pravah/payments public API', () => {
  it('exposes the module name, contracts, errors, the env schema and the state machine', () => {
    expect(MODULE_NAME).toBe('payments');
    expect(PaymentErrors.WebhookSignatureInvalid.code).toBe('PAYMENTS_WEBHOOK_SIGNATURE_INVALID');
    expect(paymentStateMachine.canTransition('created', 'capture')).toBe(true);
    expect(paymentsEnvSchema.safeParse({}).success).toBe(true);
    expect(
      CreatePaymentOrderInputSchema.safeParse({
        organizationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        flow: 'business_collection',
        referenceType: 'invoice',
        referenceId: 'dddddddd-0000-4000-8000-000000000001',
        idempotencyKey: 'checkout-0001',
      }).success,
    ).toBe(true);
    expect(
      WebhookInputSchema.safeParse({ provider: 'razorpay', rawBody: '{}', signature: null })
        .success,
    ).toBe(true);
  });

  it('runs the whole flow on the in-memory module: setup, order, simulated capture, event', async () => {
    const clock = new FixedClock('2026-04-01T09:00:00.000Z');
    const bus = new InMemoryEventBus();
    const payments = createInMemoryPayments({
      clock,
      ids: new SequentialIdGenerator(),
      publisher: bus,
    });
    const owner = createActorContext({
      organizationId: asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
      actorId: asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000001'),
      permissions: '*',
      clock,
      logger: new MemoryLogger(),
    });
    const setup = await payments.useCases.setupCollections.execute(
      {
        mode: 'route',
        organizationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        legalName: 'Chai Point',
        email: 'owner@chaipoint.example',
        phone: '+919876543210',
        businessType: 'proprietorship',
        bankAccount: {
          accountNumber: '123456789012',
          ifsc: 'HDFC0001234',
          beneficiaryName: 'Chai Point',
        },
      },
      owner,
    );
    expect(setup.ok).toBe(true);
    const order = await payments.useCases.createPaymentOrder.execute(
      {
        organizationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        flow: 'business_collection',
        referenceType: 'order',
        referenceId: 'dddddddd-0000-4000-8000-0000000000aa',
        amount: { amount: '45000', currency: 'INR' },
        idempotencyKey: 'storefront-order-0001',
      },
      owner,
    );
    if (!order.ok) throw new Error(order.error.toString());
    const paid = await payments.useCases.simulateMockPayment.execute(
      { paymentId: order.value.payment.id, outcome: 'captured' },
      owner,
    );
    expect(paid.ok && paid.value.payment.status).toBe('captured');
    expect(
      bus
        .ofName('PaymentCaptured')
        .map((e) => PaymentCaptured.schema.parse(e.payload).referenceType),
    ).toEqual(['order']);
    expect(await new HmacSha256WebhookVerifier().verify('{}', 'f'.repeat(64), 'secret')).toBe(
      false,
    );
  });
});
