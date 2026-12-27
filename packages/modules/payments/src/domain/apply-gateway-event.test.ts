import { describe, expect, it } from 'vitest';
import { applyPaymentEvent, lookupKeys } from './apply-gateway-event';
import { isDunningStatus, isPaymentScoped, type PaymentScopedEvent } from './gateway-event';
import { PRAVAH_NOTES } from './notes';
import { isLinkActive, paymentLinkStateMachine, type PaymentLink } from './payment-link';
import { aPayment, at, capturedPayment, inr, ORG, PAYMENT_ID, refundId } from './test-support';
import { asId } from '@pravah/kernel';

const newRefundId = () => refundId(77);

describe('applyPaymentEvent', () => {
  it('routes authorize, capture and fail to the aggregate', () => {
    const base = { gatewayOrderId: 'order_1', notes: {}, at: at(5) } as const;
    const authorized = applyPaymentEvent(
      aPayment(),
      {
        ...base,
        kind: 'payment.authorized',
        gatewayPaymentId: 'pay_1',
        amount: inr(118_000),
        method: 'card',
      },
      newRefundId,
    );
    expect(authorized.ok && authorized.value.payment.status).toBe('authorized');
    const captured = applyPaymentEvent(
      aPayment(),
      {
        ...base,
        kind: 'payment.captured',
        gatewayPaymentId: 'pay_1',
        amount: inr(118_000),
        fee: null,
        tax: null,
        method: 'upi',
      },
      newRefundId,
    );
    expect(captured.ok && captured.value.events.map((e) => e.name)).toEqual(['PaymentCaptured']);
    const failed = applyPaymentEvent(
      aPayment(),
      {
        ...base,
        kind: 'payment.failed',
        gatewayPaymentId: 'pay_1',
        amount: inr(118_000),
        reason: 'declined',
      },
      newRefundId,
    );
    expect(failed.ok && failed.value.events.map((e) => e.name)).toEqual(['PaymentFailed']);
  });

  it('settles refunds by our id in the notes, by gateway id, or as a new refund', () => {
    const event = (
      kind: 'refund.created' | 'refund.processed' | 'refund.failed',
    ): PaymentScopedEvent => ({
      kind,
      gatewayRefundId: 'rfnd_1',
      gatewayPaymentId: 'pay_mock_000001',
      amount: inr(18_000),
      reason: 'damaged',
      notes: {},
      at: at(400),
    });
    const created = applyPaymentEvent(capturedPayment(), event('refund.created'), newRefundId);
    expect(created.ok && created.value.refund?.status).toBe('pending');
    if (!created.ok) return;
    const processed = applyPaymentEvent(
      created.value.payment,
      event('refund.processed'),
      newRefundId,
    );
    expect(processed.ok && processed.value.events.map((e) => e.name)).toEqual(['PaymentRefunded']);
    const failed = applyPaymentEvent(capturedPayment(), event('refund.failed'), newRefundId);
    expect(failed.ok && failed.value.refund?.failureReason).toBe('damaged');
  });
});

describe('lookupKeys and classifiers', () => {
  it('prefers gateway ids and reads our payment id from the notes', () => {
    const keys = lookupKeys({
      kind: 'refund.processed',
      gatewayRefundId: 'rfnd_1',
      gatewayPaymentId: 'pay_1',
      amount: inr(1),
      reason: null,
      notes: { [PRAVAH_NOTES.paymentId]: PAYMENT_ID },
      at: at(1),
    });
    expect(keys).toEqual({
      gatewayPaymentId: 'pay_1',
      gatewayOrderId: null,
      paymentId: PAYMENT_ID,
    });
    expect(
      isPaymentScoped({ kind: 'ignored', eventType: 'order.paid', notes: {}, at: at(1) }),
    ).toBe(false);
    expect(isDunningStatus('halted')).toBe(true);
    expect(isDunningStatus('active')).toBe(false);
  });

  it('knows when a payment link is still open', () => {
    const link: PaymentLink = {
      id: asId('99999999-0000-4000-8000-000000000001'),
      organizationId: ORG,
      invoiceId: asId('dddddddd-0000-4000-8000-000000000001'),
      paymentId: PAYMENT_ID,
      provider: 'mock',
      gatewayLinkId: 'plink_1',
      shortUrl: 'https://rzp.io/i/x',
      amount: inr(100),
      status: 'created',
      expiresAt: at(3600),
      paidAt: null,
      cancelledAt: null,
      createdAt: at(0),
    };
    expect(isLinkActive(link, at(60))).toBe(true);
    expect(isLinkActive(link, at(7200))).toBe(false);
    expect(isLinkActive({ ...link, status: 'paid' }, at(60))).toBe(false);
    expect(paymentLinkStateMachine.canTransition('paid', 'cancel')).toBe(false);
  });
});
