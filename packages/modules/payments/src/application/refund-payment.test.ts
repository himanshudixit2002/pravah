import { PaymentRefunded } from '@pravah/events';
import { err, type AsyncResult } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { PaymentErrors } from '../domain/errors';
import { type GatewayRefund } from '../domain/gateway';
import {
  createPaymentsHarness,
  INVOICE_A,
  ORG_A,
  type PaymentsHarness,
} from '../infrastructure/test-kit';

async function capturedPayment(h: PaymentsHarness) {
  await h.activateCollections();
  h.addInvoice();
  const created = await h.module.useCases.createPaymentOrder.execute(
    {
      organizationId: ORG_A,
      flow: 'business_collection',
      referenceType: 'invoice',
      referenceId: INVOICE_A,
      idempotencyKey: 'checkout-inv-0042',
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

const refund = (paymentId: string, key: string, amount?: string) => ({
  paymentId,
  reason: 'Customer returned the goods',
  idempotencyKey: key,
  ...(amount === undefined ? {} : { amount: { amount, currency: 'INR' } }),
});

describe('RefundPayment', () => {
  it('refunds in full: processed at once by the mock, PaymentRefunded emitted, payment refunded', async () => {
    const h = createPaymentsHarness();
    const payment = await capturedPayment(h);
    const result = await h.module.useCases.refundPayment.execute(
      refund(payment.id, 'refund-full-0001'),
      h.cashier,
    );
    expect(result.ok && result.value.payment).toMatchObject({
      status: 'refunded',
      refunded: { amount: '118000', currency: 'INR' },
      refundable: { amount: '0', currency: 'INR' },
    });
    expect(result.ok && result.value.refund).toMatchObject({
      status: 'processed',
      gatewayRefundId: 'rfnd_mock_000001',
    });
    expect(PaymentRefunded.schema.parse(h.published('PaymentRefunded')[0])).toMatchObject({
      isPartial: false,
      reason: 'Customer returned the goods',
      customerId: 'cccccccc-0000-4000-8000-000000000001',
    });
  });

  it('allows partial refunds up to the captured amount and is idempotent by key', async () => {
    const h = createPaymentsHarness();
    const payment = await capturedPayment(h);
    const first = await h.module.useCases.refundPayment.execute(
      refund(payment.id, 'refund-part-0001', '100000'),
      h.cashier,
    );
    expect(first.ok && first.value.payment.status).toBe('captured');
    const repeat = await h.module.useCases.refundPayment.execute(
      refund(payment.id, 'refund-part-0001', '100000'),
      h.cashier,
    );
    expect(repeat.ok && repeat.value.refund.id).toBe(first.ok ? first.value.refund.id : null);
    const over = await h.module.useCases.refundPayment.execute(
      refund(payment.id, 'refund-part-0002', '18001'),
      h.cashier,
    );
    expect(!over.ok && over.error.code).toBe('PAYMENTS_REFUND_EXCEEDS_AMOUNT');
    const rest = await h.module.useCases.refundPayment.execute(
      refund(payment.id, 'refund-part-0003'),
      h.cashier,
    );
    expect(rest.ok && rest.value.refund.amount.amount).toBe('18000');
    expect(rest.ok && rest.value.payment.status).toBe('refunded');
    expect(h.published('PaymentRefunded')).toHaveLength(2);
  });

  it('needs payment.record, and only captured payments can be refunded', async () => {
    const h = createPaymentsHarness();
    const payment = await capturedPayment(h);
    const viewer = await h.module.useCases.refundPayment.execute(
      refund(payment.id, 'refund-view-0001'),
      h.viewer,
    );
    expect(!viewer.ok && viewer.error.code).toBe('FORBIDDEN');
    const open = await h.module.useCases.createPaymentOrder.execute(
      {
        organizationId: ORG_A,
        flow: 'business_collection',
        referenceType: 'invoice',
        referenceId: INVOICE_A,
        idempotencyKey: 'checkout-open-0001',
      },
      h.cashier,
    );
    if (!open.ok) throw new Error(open.error.toString());
    const notCaptured = await h.module.useCases.refundPayment.execute(
      refund(open.value.payment.id, 'refund-open-0001'),
      h.cashier,
    );
    expect(!notCaptured.ok && notCaptured.error.code).toBe('PAYMENTS_NOT_REFUNDABLE');
  });

  it('releases the reservation when the gateway refuses, and keeps it pending when unreachable', async () => {
    const h = createPaymentsHarness();
    const payment = await capturedPayment(h);
    const mock = h.module.mock;
    if (mock === null) throw new Error('mock expected');
    const original = mock.gateway.createRefund.bind(mock.gateway);
    let answer: (() => AsyncResult<GatewayRefund>) | null = () =>
      Promise.resolve(err(PaymentErrors.GatewayRejected({ reason: 'test' })));
    mock.gateway.createRefund = (request) => (answer ? answer() : original(request));
    const refused = await h.module.useCases.refundPayment.execute(
      refund(payment.id, 'refund-refused-01'),
      h.cashier,
    );
    expect(!refused.ok && refused.error.code).toBe('PAYMENTS_GATEWAY_REJECTED');
    const afterRefusal = await h.module.queries.getPayment.execute(
      { paymentId: payment.id },
      h.cashier,
    );
    expect(afterRefusal.ok && afterRefusal.value.refundable.amount).toBe('118000');
    expect(afterRefusal.ok && afterRefusal.value.refunds[0]?.status).toBe('failed');

    answer = () => Promise.resolve(err(PaymentErrors.GatewayUnavailable({ reason: 'timeout' })));
    const timeout = await h.module.useCases.refundPayment.execute(
      refund(payment.id, 'refund-timeout-1', '18000'),
      h.cashier,
    );
    expect(!timeout.ok && timeout.error.code).toBe('PAYMENTS_GATEWAY_UNAVAILABLE');
    answer = null;
    const retry = await h.module.useCases.refundPayment.execute(
      refund(payment.id, 'refund-timeout-1', '18000'),
      h.cashier,
    );
    expect(!retry.ok && retry.error.code).toBe('PAYMENTS_REFUND_IN_PROGRESS');
    const state = await h.module.queries.getPayment.execute({ paymentId: payment.id }, h.cashier);
    expect(state.ok && state.value.refundable.amount).toBe('100000');
  });
});
