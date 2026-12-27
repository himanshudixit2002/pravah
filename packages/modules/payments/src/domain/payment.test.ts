import { PaymentCaptured, PaymentFailed } from '@pravah/events';
import { describe, expect, it } from 'vitest';
import { PAYMENT_EVENTS, paymentStateMachine } from './payment-status';
import { aPayment, anIntent, at, capturedPayment, CUSTOMER, inr, ORG, T0 } from './test-support';
import { asId } from '@pravah/kernel';

describe('payment state machine', () => {
  it('matches the documented transition table (mirrored by app.payments_next_status)', () => {
    const table = Object.fromEntries(
      paymentStateMachine.states.map((state) => [
        state,
        Object.fromEntries(
          PAYMENT_EVENTS.flatMap((event) => {
            const next = paymentStateMachine.transition(state, event);
            return next.ok ? [[event, next.value]] : [];
          }),
        ),
      ]),
    );
    expect(table).toEqual({
      created: {
        authorize: 'authorized',
        capture: 'captured',
        fail: 'failed',
        cancel: 'cancelled',
      },
      authorized: { capture: 'captured', fail: 'failed' },
      failed: { authorize: 'authorized', capture: 'captured', fail: 'failed', cancel: 'cancelled' },
      captured: { refund_partial: 'captured', refund_full: 'refunded' },
      refunded: {},
      cancelled: { capture: 'captured' },
    });
    expect(paymentStateMachine.isTerminal('refunded')).toBe(true);
    expect(paymentStateMachine.isTerminal('failed')).toBe(false);
    const refused = paymentStateMachine.transition('refunded', 'capture');
    expect(!refused.ok && refused.error.code).toBe('INVALID_STATE_TRANSITION');
  });
});

describe('Payment.create', () => {
  it('starts created, keeps the intent and drops the collection mode for platform billing', () => {
    const payment = aPayment();
    expect(payment.status).toBe('created');
    expect(payment.props.amount.equals(inr(118_000))).toBe(true);
    expect(payment.props.collectionMode).toBe('route');
    expect(payment.props.version).toBe(1);
    const billing = aPayment({
      intent: anIntent({ flow: 'platform_billing', customerId: null }),
    });
    expect(billing.props.collectionMode).toBeNull();
    expect(billing.refundable().isZero()).toBe(true);
  });
});

describe('capture', () => {
  it('captures once, emits a PaymentCaptured the catalog accepts, and treats repeats as no-ops', () => {
    const result = aPayment().capture({
      gatewayPaymentId: 'pay_1',
      amount: inr(118_000),
      fee: inr(2_360),
      tax: inr(425),
      method: 'card',
      at: at(30),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { payment, events, changed } = result.value;
    expect(changed).toBe(true);
    expect(payment.status).toBe('captured');
    expect(payment.props.capturedAt).toEqual(at(30));
    expect(payment.props.version).toBe(2);
    expect(events).toHaveLength(1);
    const payload = PaymentCaptured.schema.parse(events[0]?.payload);
    expect(payload).toMatchObject({
      organizationId: ORG,
      providerPaymentId: 'pay_1',
      customerId: CUSTOMER,
      amount: { amount: '118000', currency: 'INR' },
      fee: { amount: '2360', currency: 'INR' },
      method: 'card',
      capturedAt: '2026-04-01T09:00:30.000Z',
    });
    const again = payment.capture({
      gatewayPaymentId: 'pay_1',
      amount: inr(118_000),
      fee: null,
      tax: null,
      method: 'card',
      at: at(90),
    });
    expect(again.ok && again.value.changed).toBe(false);
  });

  it('refuses a second captured attempt on the same order and a different amount', () => {
    const captured = capturedPayment();
    const second = captured.capture({
      gatewayPaymentId: 'pay_other',
      amount: inr(118_000),
      fee: null,
      tax: null,
      method: 'upi',
      at: at(120),
    });
    expect(!second.ok && second.error.code).toBe('PAYMENTS_DOUBLE_CAPTURE');
    const short = aPayment().capture({
      gatewayPaymentId: 'pay_1',
      amount: inr(100),
      fee: null,
      tax: null,
      method: 'upi',
      at: at(30),
    });
    expect(!short.ok && short.error.code).toBe('PAYMENTS_AMOUNT_MISMATCH');
  });

  it('accepts money captured after a failed attempt and after the order was cancelled', () => {
    const failed = aPayment().fail({ gatewayPaymentId: 'pay_a', reason: 'declined', at: at(10) });
    expect(failed.ok).toBe(true);
    if (!failed.ok) return;
    const retried = failed.value.payment.capture({
      gatewayPaymentId: 'pay_b',
      amount: inr(118_000),
      fee: null,
      tax: null,
      method: 'upi',
      at: at(20),
    });
    expect(retried.ok && retried.value.payment.props.gatewayPaymentId).toBe('pay_b');
    expect(retried.ok && retried.value.payment.props.failureReason).toBeNull();
    const cancelled = aPayment().cancel(at(5)).payment;
    expect(cancelled.status).toBe('cancelled');
    const late = cancelled.capture({
      gatewayPaymentId: 'pay_c',
      amount: inr(118_000),
      fee: null,
      tax: null,
      method: 'card',
      at: at(30),
    });
    expect(late.ok && late.value.payment.status).toBe('captured');
  });
});

describe('authorize and fail', () => {
  it('authorizes without events and ignores stale authorizations', () => {
    const result = aPayment().authorize({ gatewayPaymentId: 'pay_1', method: 'card', at: at(5) });
    expect(result.ok && result.value.payment.status).toBe('authorized');
    expect(result.ok && result.value.events).toEqual([]);
    const stale = capturedPayment().authorize({
      gatewayPaymentId: 'pay_mock_000001',
      method: 'card',
      at: at(200),
    });
    expect(stale.ok && stale.value.changed).toBe(false);
    if (!result.ok) return;
    const repeat = result.value.payment.authorize({
      gatewayPaymentId: 'pay_1',
      method: 'card',
      at: at(6),
    });
    expect(repeat.ok && repeat.value.changed).toBe(false);
  });

  it('fails with a catalog-valid PaymentFailed, once per attempt', () => {
    const result = aPayment().fail({
      gatewayPaymentId: 'pay_1',
      reason: 'card declined',
      at: at(5),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const payload = PaymentFailed.schema.parse(result.value.events[0]?.payload);
    expect(payload).toMatchObject({
      reason: 'card declined',
      failedAt: '2026-04-01T09:00:05.000Z',
    });
    const duplicate = result.value.payment.fail({
      gatewayPaymentId: 'pay_1',
      reason: 'card declined',
      at: at(6),
    });
    expect(duplicate.ok && duplicate.value.changed).toBe(false);
    const nextAttempt = result.value.payment.fail({
      gatewayPaymentId: 'pay_2',
      reason: 'insufficient funds',
      at: at(7),
    });
    expect(nextAttempt.ok && nextAttempt.value.events).toHaveLength(1);
  });

  it('ignores failures that arrive after a capture or for another attempt than the authorized one', () => {
    const late = capturedPayment().fail({ gatewayPaymentId: 'pay_x', reason: 'late', at: at(300) });
    expect(late.ok && late.value.changed).toBe(false);
    const authorized = aPayment().authorize({
      gatewayPaymentId: 'pay_1',
      method: 'card',
      at: at(1),
    });
    if (!authorized.ok) throw new Error('authorize failed');
    const other = authorized.value.payment.fail({
      gatewayPaymentId: 'pay_2',
      reason: 'declined',
      at: at(2),
    });
    expect(other.ok && other.value.changed).toBe(false);
  });
});

describe('cancel and customer reassignment', () => {
  it('cancels open orders only', () => {
    expect(aPayment().cancel(T0).changed).toBe(true);
    expect(capturedPayment().cancel(T0).changed).toBe(false);
  });

  it('moves a merged customer to the survivor and leaves others alone', () => {
    const survivor = asId<'CustomerId'>('cccccccc-0000-4000-8000-000000000099');
    const moved = aPayment().reassignCustomer(survivor, [CUSTOMER]);
    expect(moved.props.customerId).toBe(survivor);
    expect(moved.props.version).toBe(2);
    const untouched = aPayment().reassignCustomer(survivor, [survivor]);
    expect(untouched.props.version).toBe(1);
  });
});
