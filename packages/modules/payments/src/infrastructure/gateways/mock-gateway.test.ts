import { FixedClock, Money } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { HmacSha256WebhookVerifier } from '../crypto/hmac-webhook-verifier';
import { RazorpayWebhookParser } from '../razorpay/webhook-parser';
import { MockPaymentGateway } from './mock-gateway';
import { MockGatewayState } from './mock-state';
import { MockWebhookSimulator } from './mock-webhooks';

const display = {
  name: 'Shop',
  description: 'Order',
  prefill: { name: null, email: null, contact: null },
  themeColor: '#4F46E5',
};

describe('MockPaymentGateway across processes', () => {
  it('uses unique ids when the wiring builds a module per request', async () => {
    const clock = new FixedClock();
    let n = 0;
    const suffix = () => `u${(n += 1).toString().padStart(4, '0')}`;
    const first = new MockPaymentGateway(clock, new MockGatewayState(clock, suffix));
    const second = new MockPaymentGateway(clock, new MockGatewayState(clock, suffix));
    const a = await first.createOrder({
      amount: Money.of(100, 'INR'),
      receipt: 'r',
      notes: {},
      display,
    });
    const b = await second.createOrder({
      amount: Money.of(100, 'INR'),
      receipt: 'r',
      notes: {},
      display,
    });
    expect(a.ok && a.value.gatewayOrderId).toBe('order_mock_u0001');
    expect(b.ok && b.value.gatewayOrderId).toBe('order_mock_u0002');
  });

  it('simulates checkout for an order another instance created, from the stored payment', async () => {
    const clock = new FixedClock('2026-04-01T09:00:00.000Z');
    const creator = new MockPaymentGateway(clock);
    const order = await creator.createOrder({
      amount: Money.of(25_000, 'INR'),
      receipt: 'r',
      notes: { pravah_payment_id: 'p-1' },
      display,
    });
    if (!order.ok) throw new Error(order.error.toString());
    const verifier = new HmacSha256WebhookVerifier();
    const simulator = new MockWebhookSimulator(
      new MockPaymentGateway(clock),
      'secret-for-tests',
      verifier,
    );
    const webhook = await simulator.simulate({
      gatewayOrderId: order.value.gatewayOrderId,
      amount: Money.of(25_000, 'INR'),
      notes: { pravah_payment_id: 'p-1' },
      outcome: 'captured',
      method: 'card',
    });
    if (!webhook.ok) throw new Error(webhook.error.toString());
    expect(
      await verifier.verify(webhook.value.rawBody, webhook.value.signature, 'secret-for-tests'),
    ).toBe(true);
    const parsed = new RazorpayWebhookParser('mock').parse(webhook.value.rawBody, {
      eventId: webhook.value.eventId,
    });
    expect(parsed.ok && parsed.value.event).toMatchObject({
      kind: 'payment.captured',
      gatewayOrderId: order.value.gatewayOrderId,
      notes: { pravah_payment_id: 'p-1' },
      method: 'card',
    });
  });

  it('accepts refunds, transfers and cancellations for ids it never saw (our tables hold the caps)', async () => {
    const gateway = new MockPaymentGateway(new FixedClock());
    const refund = await gateway.createRefund({
      gatewayPaymentId: 'pay_elsewhere',
      amount: Money.of(500, 'INR'),
      receipt: 'r',
      notes: {},
      reverseTransfers: false,
    });
    expect(refund.ok && refund.value).toMatchObject({
      status: 'processed',
      gatewayPaymentId: 'pay_elsewhere',
    });
    const transfer = await gateway.createTransfer({
      gatewayPaymentId: 'pay_elsewhere',
      linkedAccountId: 'acc_1',
      amount: Money.of(400, 'INR'),
      notes: {},
    });
    expect(transfer.ok && transfer.value.status).toBe('processed');
    const cancelled = await gateway.cancelPaymentLink('plink_elsewhere');
    expect(cancelled.ok && cancelled.value.status).toBe('cancelled');
  });
});
