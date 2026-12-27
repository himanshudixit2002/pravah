import { PaymentRefunded } from '@pravah/events';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { type Payment } from './payment';
import { refundTotals } from './refund';
import { aPayment, at, capturedPayment, inr, refundId } from './test-support';

function request(payment: Payment, n: number, amountMinor: number, key: string | null = null) {
  return payment.requestRefund({
    refundId: refundId(n),
    amount: inr(amountMinor),
    reason: 'customer returned goods',
    idempotencyKey: key,
    createdBy: null,
    at: at(100 + n),
  });
}

function settle(
  payment: Payment,
  n: number | null,
  gatewayRefundId: string,
  amountMinor: number,
  outcome: 'pending' | 'processed' | 'failed',
) {
  return payment.settleRefund({
    refundId: n === null ? null : refundId(n),
    gatewayRefundId,
    amount: inr(amountMinor),
    outcome,
    failureReason: outcome === 'failed' ? 'bank rejected' : null,
    reason: null,
    at: at(500),
    newRefundId: refundId(900),
  });
}

describe('requestRefund', () => {
  it('reserves a pending refund on a captured payment and is idempotent by key', () => {
    const first = request(capturedPayment(), 1, 50_000, 'refund-key-1');
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.value.refund?.status).toBe('pending');
    expect(first.value.events).toEqual([]);
    expect(first.value.payment.refundable().equals(inr(68_000))).toBe(true);
    const repeat = request(first.value.payment, 2, 50_000, 'refund-key-1');
    expect(repeat.ok && repeat.value.changed).toBe(false);
    expect(repeat.ok && repeat.value.refund?.id).toBe(refundId(1));
    const reused = request(first.value.payment, 3, 10_000, 'refund-key-1');
    expect(!reused.ok && reused.error.code).toBe('PAYMENTS_IDEMPOTENCY_KEY_REUSED');
  });

  it('refuses uncaptured payments, zero amounts and more than what is left', () => {
    expect(request(aPayment(), 1, 100).ok).toBe(false);
    const zero = request(capturedPayment(), 1, 0);
    expect(!zero.ok && zero.error.code).toBe('PAYMENTS_INVALID_AMOUNT');
    const over = request(capturedPayment(), 1, 118_001);
    expect(!over.ok && over.error.code).toBe('PAYMENTS_REFUND_EXCEEDS_AMOUNT');
  });
});

describe('settleRefund', () => {
  it('processes a reserved refund, emits PaymentRefunded and moves to refunded when full', () => {
    const reserved = request(capturedPayment(), 1, 118_000);
    if (!reserved.ok) throw new Error('reserve failed');
    const done = settle(reserved.value.payment, 1, 'rfnd_1', 118_000, 'processed');
    expect(done.ok).toBe(true);
    if (!done.ok) return;
    expect(done.value.payment.status).toBe('refunded');
    const payload = PaymentRefunded.schema.parse(done.value.events[0]?.payload);
    expect(payload).toMatchObject({
      refundId: refundId(1),
      providerRefundId: 'rfnd_1',
      amount: { amount: '118000', currency: 'INR' },
      isPartial: false,
    });
    const duplicate = settle(done.value.payment, null, 'rfnd_1', 118_000, 'processed');
    expect(duplicate.ok && duplicate.value.changed).toBe(false);
  });

  it('marks partial refunds as partial until the last one completes the payment', () => {
    let payment = capturedPayment(10_000);
    const partials: boolean[] = [];
    for (const [n, amount] of [
      [1, 4_000],
      [2, 6_000],
    ] as const) {
      const reserved = request(payment, n, amount);
      if (!reserved.ok) throw new Error('reserve failed');
      const done = settle(reserved.value.payment, n, `rfnd_${n}`, amount, 'processed');
      if (!done.ok) throw new Error('settle failed');
      partials.push(PaymentRefunded.schema.parse(done.value.events[0]?.payload).isPartial);
      payment = done.value.payment;
    }
    expect(partials).toEqual([true, false]);
    expect(payment.status).toBe('refunded');
  });

  it('releases a failed refund and records the gateway id of a pending one', () => {
    const reserved = request(capturedPayment(), 1, 100_000);
    if (!reserved.ok) throw new Error('reserve failed');
    const pending = settle(reserved.value.payment, 1, 'rfnd_1', 100_000, 'pending');
    expect(pending.ok && pending.value.refund?.gatewayRefundId).toBe('rfnd_1');
    if (!pending.ok) return;
    const failed = settle(pending.value.payment, 1, 'rfnd_1', 100_000, 'failed');
    expect(failed.ok && failed.value.refund?.status).toBe('failed');
    if (!failed.ok) return;
    expect(failed.value.payment.refundable().equals(inr(118_000))).toBe(true);
    const mismatch = settle(failed.value.payment, 1, 'rfnd_1', 1, 'processed');
    expect(!mismatch.ok && mismatch.error.code).toBe('PAYMENTS_AMOUNT_MISMATCH');
  });

  it('records refunds made on the provider dashboard, and parks refunds before capture', () => {
    const external = settle(capturedPayment(), null, 'rfnd_dash', 18_000, 'processed');
    expect(external.ok && external.value.refund?.id).toBe(refundId(900));
    expect(external.ok && external.value.events).toHaveLength(1);
    const early = settle(aPayment(), null, 'rfnd_early', 18_000, 'processed');
    expect(!early.ok && early.error.code).toBe('PAYMENTS_EVENT_OUT_OF_ORDER');
    const tooMuch = settle(capturedPayment(), null, 'rfnd_big', 200_000, 'processed');
    expect(!tooMuch.ok && tooMuch.error.code).toBe('PAYMENTS_REFUND_EXCEEDS_AMOUNT');
  });
});

describe('refund invariants (property)', () => {
  it('never refunds more than the captured amount, whatever the sequence of requests and outcomes', () => {
    const step = fc.record({
      amount: fc.integer({ min: 1, max: 60_000 }),
      outcome: fc.constantFrom('processed' as const, 'failed' as const, 'pending' as const),
    });
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 200_000 }),
        fc.array(step, { maxLength: 12 }),
        (total, steps) => {
          let payment = capturedPayment(total);
          steps.forEach((s, i) => {
            const reserved = request(payment, i + 1, s.amount);
            if (!reserved.ok) {
              // A fully refunded payment is closed; a captured one refuses only what does not fit.
              expect(reserved.error.code).toBe(
                payment.status === 'refunded'
                  ? 'PAYMENTS_NOT_REFUNDABLE'
                  : 'PAYMENTS_REFUND_EXCEEDS_AMOUNT',
              );
              if (payment.status === 'captured') {
                expect(inr(s.amount).greaterThan(payment.refundable())).toBe(true);
              }
              return;
            }
            const settled = settle(reserved.value.payment, i + 1, `rfnd_${i}`, s.amount, s.outcome);
            if (!settled.ok) throw new Error(settled.error.toString());
            payment = settled.value.payment;
          });
          const totals = refundTotals(payment.props.refunds, 'INR');
          expect(totals.reserved.lessThanOrEqual(inr(total))).toBe(true);
          expect(payment.refundable().add(totals.reserved).lessThanOrEqual(inr(total))).toBe(true);
          expect(payment.status === 'refunded').toBe(totals.processed.equals(inr(total)));
        },
      ),
      { numRuns: 300 },
    );
  });
});
