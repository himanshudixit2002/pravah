import { PaymentCaptured, PaymentFailed, PaymentRefunded } from '@pravah/events';
import { asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { HmacSha256WebhookVerifier } from '../infrastructure/crypto/hmac-webhook-verifier';
import { IN_MEMORY_WEBHOOK_SECRET } from '../infrastructure/factories';
import {
  paymentCapturedFixture,
  refundProcessedFixture,
} from '../infrastructure/razorpay/webhook-fixtures';
import {
  createPaymentsHarness,
  INVOICE_A,
  ORG_A,
  type PaymentsHarness,
} from '../infrastructure/test-kit';

const verifier = new HmacSha256WebhookVerifier();

async function signed(body: unknown, eventId: string | null = null) {
  const rawBody = JSON.stringify(body);
  return {
    provider: 'mock',
    rawBody,
    signature: await verifier.sign(rawBody, IN_MEMORY_WEBHOOK_SECRET),
    eventId,
  };
}

async function orderFor(h: PaymentsHarness, key = 'checkout-inv-0042') {
  await h.activateCollections();
  h.addInvoice();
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
  return created.value.payment;
}

describe('HandleWebhook with the mock gateway end to end', () => {
  it('order -> simulated capture -> PaymentCaptured with fee and tax, status captured', async () => {
    const h = createPaymentsHarness();
    const payment = await orderFor(h);
    const result = await h.module.useCases.simulateMockPayment.execute(
      { paymentId: payment.id, outcome: 'captured' },
      h.shopper,
    );
    expect(result.ok && result.value.webhook).toMatchObject({
      status: 'processed',
      httpStatus: 200,
      paymentId: payment.id,
    });
    expect(result.ok && result.value.payment).toMatchObject({
      status: 'captured',
      gatewayPaymentId: 'pay_mock_000001',
      method: 'upi',
      fee: { amount: '2360', currency: 'INR' },
      tax: { amount: '425', currency: 'INR' },
    });
    const [event] = h.published('PaymentCaptured');
    expect(PaymentCaptured.schema.parse(event)).toMatchObject({
      paymentId: payment.id,
      flow: 'business_collection',
      referenceType: 'invoice',
      referenceId: INVOICE_A,
      provider: 'mock',
    });
    const stored = [...h.module.fakes.store.events.values()];
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      status: 'processed',
      signatureValid: true,
      attempts: 1,
      paymentId: payment.id,
    });
  });

  it('records a failed attempt as PaymentFailed and accepts a later successful retry', async () => {
    const h = createPaymentsHarness();
    const payment = await orderFor(h);
    const failed = await h.module.useCases.simulateMockPayment.execute(
      { paymentId: payment.id, outcome: 'failed' },
      h.cashier,
    );
    expect(failed.ok && failed.value.payment.status).toBe('failed');
    expect(PaymentFailed.schema.parse(h.published('PaymentFailed')[0])).toMatchObject({
      reason: 'Payment was declined by the bank',
    });
    const retried = await h.module.useCases.simulateMockPayment.execute(
      { paymentId: payment.id, outcome: 'captured' },
      h.cashier,
    );
    expect(retried.ok && retried.value.payment.status).toBe('captured');
  });
});

describe('HandleWebhook idempotency and trust', () => {
  it('treats a redelivered event as a no-op', async () => {
    const h = createPaymentsHarness();
    const payment = await orderFor(h);
    const body = paymentCapturedFixture({
      orderId: payment.gatewayOrderId,
      amount: 118_000,
      paymentId: 'pay_dup',
    });
    const input = await signed(body, 'evt_dup_1');
    const first = await h.module.useCases.handleWebhook.execute(input, h.service);
    const second = await h.module.useCases.handleWebhook.execute(input, h.service);
    expect(first.ok && first.value.status).toBe('processed');
    expect(second.ok && second.value).toMatchObject({ status: 'duplicate', httpStatus: 200 });
    expect(h.published('PaymentCaptured')).toHaveLength(1);
    expect(h.module.fakes.store.events.size).toBe(1);
  });

  it('stores a body with a bad signature as rejected, never interprets it, and answers 401', async () => {
    const h = createPaymentsHarness();
    const payment = await orderFor(h);
    const body = JSON.stringify(paymentCapturedFixture({ orderId: payment.gatewayOrderId }));
    const forged = await h.module.useCases.handleWebhook.execute(
      { provider: 'mock', rawBody: body, signature: 'f'.repeat(64), eventId: 'evt_real_1' },
      h.service,
    );
    expect(forged.ok && forged.value).toMatchObject({ status: 'rejected', httpStatus: 401 });
    const unsigned = await h.module.useCases.handleWebhook.execute(
      { provider: 'mock', rawBody: '{oops', signature: null },
      h.service,
    );
    expect(unsigned.ok && unsigned.value.status).toBe('rejected');
    expect(h.published('PaymentCaptured')).toEqual([]);
    expect(h.module.fakes.store.payments.get(asId(payment.id))?.status).toBe('created');
    // The forged body did not claim the real event id: the genuine delivery still processes.
    const genuine = await h.module.useCases.handleWebhook.execute(
      { ...(await signed(JSON.parse(body))), eventId: 'evt_real_1' },
      h.service,
    );
    expect(genuine.ok && genuine.value.status).toBe('processed');
  });

  it('accepts webhooks from the service role only, for the configured provider only', async () => {
    const h = createPaymentsHarness();
    const input = await signed(paymentCapturedFixture());
    const user = await h.module.useCases.handleWebhook.execute(input, h.owner);
    expect(!user.ok && user.error.code).toBe('FORBIDDEN');
    const razorpay = await h.module.useCases.handleWebhook.execute(
      { ...input, provider: 'razorpay' },
      h.service,
    );
    expect(!razorpay.ok && razorpay.error.code).toBe('VALIDATION_FAILED');
  });

  it('parks a verified body it cannot read and ignores event types it does not act on', async () => {
    const h = createPaymentsHarness();
    const unreadable = await h.module.useCases.handleWebhook.execute(
      await signed({ hello: 'world' }, 'evt_x'),
      h.service,
    );
    expect(unreadable.ok && unreadable.value).toMatchObject({
      status: 'parked',
      errorCode: 'PAYMENTS_WEBHOOK_PAYLOAD_INVALID',
    });
    const ignored = await h.module.useCases.handleWebhook.execute(
      await signed({ ...paymentCapturedFixture(), event: 'order.paid' }),
      h.service,
    );
    expect(ignored.ok && ignored.value.status).toBe('ignored');
  });
});

describe('out-of-order events', () => {
  it('parks a refund that arrives before its capture, then applies it once the capture is in', async () => {
    const h = createPaymentsHarness();
    const payment = await orderFor(h);
    const refund = await signed(
      refundProcessedFixture({
        paymentId: 'pay_ooo',
        refundAmount: 18_000,
        notes: { pravah_payment_id: payment.id },
      }),
      'evt_refund_1',
    );
    const early = await h.module.useCases.handleWebhook.execute(refund, h.service);
    expect(early.ok && early.value).toMatchObject({
      status: 'parked',
      errorCode: 'PAYMENTS_EVENT_OUT_OF_ORDER',
    });
    expect(h.published('PaymentRefunded')).toEqual([]);
    const capture = await signed(
      paymentCapturedFixture({
        orderId: payment.gatewayOrderId,
        paymentId: 'pay_ooo',
        amount: 118_000,
      }),
      'evt_capture_1',
    );
    await h.module.useCases.handleWebhook.execute(capture, h.service);
    const retry = await h.module.useCases.retryParkedWebhooks.execute({}, h.service);
    expect(retry.ok && retry.value).toEqual({ attempted: 1, processed: 1, stillParked: 0 });
    expect(PaymentRefunded.schema.parse(h.published('PaymentRefunded')[0])).toMatchObject({
      providerRefundId: 'rfnd_FP8QHiV938haTz',
      amount: { amount: '18000', currency: 'INR' },
      isPartial: true,
    });
    const redelivered = await h.module.useCases.handleWebhook.execute(refund, h.service);
    expect(redelivered.ok && redelivered.value.status).toBe('duplicate');
  });

  it('parks a capture for an unknown order and lets an admin replay it', async () => {
    const h = createPaymentsHarness();
    const stray = await h.module.useCases.handleWebhook.execute(
      await signed(
        paymentCapturedFixture({ orderId: 'order_unknown', paymentId: 'pay_unknown' }),
        'evt_stray',
      ),
      h.service,
    );
    expect(stray.ok && stray.value.errorCode).toBe('PAYMENTS_PAYMENT_NOT_FOUND');
    if (!stray.ok || stray.value.eventId === null) return;
    const replay = await h.module.useCases.replayWebhookEvent.execute(
      { eventId: stray.value.eventId },
      h.admin,
    );
    expect(replay.ok && replay.value.status).toBe('parked');
    const record = h.module.fakes.store.events.get(asId(stray.value.eventId));
    expect(record?.attempts).toBe(2);
    const forbidden = await h.module.useCases.replayWebhookEvent.execute(
      { eventId: stray.value.eventId },
      h.owner,
    );
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
  });

  it('flags a capture whose amount differs from the order instead of recording it', async () => {
    const h = createPaymentsHarness();
    const payment = await orderFor(h);
    const short = await h.module.useCases.handleWebhook.execute(
      await signed(
        paymentCapturedFixture({
          orderId: payment.gatewayOrderId,
          amount: 100,
          paymentId: 'pay_short',
        }),
        'evt_s',
      ),
      h.service,
    );
    expect(short.ok && short.value.errorCode).toBe('PAYMENTS_AMOUNT_MISMATCH');
    expect(h.module.fakes.store.payments.get(asId(payment.id))?.status).toBe('created');
    expect(h.published('PaymentCaptured')).toEqual([]);
  });
});
