import { describe, expect, it } from 'vitest';
import { RazorpayWebhookParser } from './webhook-parser';
import {
  paymentCapturedFixture,
  paymentFailedFixture,
  paymentLinkPaidFixture,
  refundProcessedFixture,
  subscriptionChargedFixture,
  subscriptionStatusFixture,
  transferProcessedFixture,
} from './webhook-fixtures';

const parser = new RazorpayWebhookParser();

function parse(body: unknown, eventId: string | null = 'evt_header_1') {
  const parsed = parser.parse(JSON.stringify(body), { eventId });
  if (!parsed.ok) throw new Error(parsed.error.toString());
  return parsed.value;
}

describe('RazorpayWebhookParser fixtures', () => {
  it('maps payment.captured with fee, tax, method, order id and the header event id', () => {
    const parsed = parse(paymentCapturedFixture({ notes: { pravah_payment_id: 'p-1' } }));
    expect(parsed.providerEventId).toBe('evt_header_1');
    expect(parsed.eventType).toBe('payment.captured');
    expect(parsed.event).toMatchObject({
      kind: 'payment.captured',
      gatewayPaymentId: 'pay_29QQoUBi66xm2f',
      gatewayOrderId: 'order_9A33XWu170gUtm',
      method: 'upi',
      notes: { pravah_payment_id: 'p-1' },
    });
    if (parsed.event.kind !== 'payment.captured') return;
    expect(parsed.event.amount.toJSON()).toEqual({ amount: '118000', currency: 'INR' });
    expect(parsed.event.fee?.amount).toBe(2_360n);
    expect(parsed.event.tax?.amount).toBe(360n);
    expect(parsed.event.at.toISOString()).toBe('2026-04-01T09:01:00.000Z');
  });

  it('maps payment.failed with the bank reason and empty notes', () => {
    const parsed = parse(paymentFailedFixture());
    expect(parsed.event).toMatchObject({
      kind: 'payment.failed',
      reason: 'Payment was declined by the bank',
      notes: {},
    });
  });

  it('maps refund.processed with the refund, payment and reason note', () => {
    const parsed = parse(refundProcessedFixture());
    expect(parsed.event).toMatchObject({
      kind: 'refund.processed',
      gatewayRefundId: 'rfnd_FP8QHiV938haTz',
      gatewayPaymentId: 'pay_29QQoUBi66xm2f',
      reason: 'Damaged item',
    });
  });

  it('maps subscription.charged and subscription status changes', () => {
    const charged = parse(subscriptionChargedFixture());
    expect(charged.event).toMatchObject({
      kind: 'subscription.charged',
      gatewaySubscriptionId: 'sub_8RlLljfA4AnDVx',
      gatewayPaymentId: 'pay_29QQoUBi66xm2f',
    });
    const halted = parse(subscriptionStatusFixture('subscription.halted'));
    expect(halted.event).toMatchObject({ kind: 'subscription.updated', status: 'halted' });
  });

  it('maps transfer.processed and payment_link.paid', () => {
    const transfer = parse(transferProcessedFixture());
    expect(transfer.event).toMatchObject({
      kind: 'transfer.processed',
      gatewayTransferId: 'trf_E9utgtfGTcpcmm',
      gatewayPaymentId: 'pay_29QQoUBi66xm2f',
      reason: null,
    });
    const link = parse(paymentLinkPaidFixture());
    expect(link.event).toMatchObject({
      kind: 'payment_link.paid',
      gatewayLinkId: 'plink_ExjpAUN3gVHrPJ',
      gatewayOrderId: 'order_FVZ95jKPZnUnsJ',
    });
  });

  it('derives a stable event id without a header and ignores unknown events', () => {
    const first = parse(paymentCapturedFixture(), null);
    const again = parse(paymentCapturedFixture(), null);
    expect(first.providerEventId).toBe('payment.captured:pay_29QQoUBi66xm2f:1775034060');
    expect(again.providerEventId).toBe(first.providerEventId);
    const order = parse({ ...paymentCapturedFixture(), event: 'order.paid' });
    expect(order.event).toMatchObject({ kind: 'ignored', eventType: 'order.paid' });
  });

  it('rejects bodies that are not JSON, not an event, or miss required fields', () => {
    expect(parser.parse('not json', { eventId: null }).ok).toBe(false);
    expect(parser.normalize({ entity: 'payment' }, { eventId: null }).ok).toBe(false);
    const broken = paymentCapturedFixture();
    const result = parser.normalize(
      { ...broken, payload: { payment: { entity: { id: 'pay_1' } } } },
      { eventId: null },
    );
    expect(!result.ok && result.error.code).toBe('PAYMENTS_WEBHOOK_PAYLOAD_INVALID');
    const badStatus = parser.normalize(
      {
        ...subscriptionStatusFixture('subscription.halted'),
        payload: { subscription: { entity: { id: 'sub_1', plan_id: 'plan_1', status: 'weird' } } },
      },
      { eventId: null },
    );
    expect(badStatus.ok).toBe(false);
  });
});
