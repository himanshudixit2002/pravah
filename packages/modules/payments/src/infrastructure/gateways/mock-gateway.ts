import {
  err,
  Money,
  ok,
  type AsyncResult,
  type Clock,
  type DomainError,
  type Result,
} from '@pravah/kernel';
import {
  buildCheckoutDescriptor,
  type CheckoutDescriptor,
  type CheckoutDisplay,
} from '../../domain/checkout';
import { PaymentErrors } from '../../domain/errors';
import {
  type DateWindow,
  type GatewayOrderRequest,
  type GatewayOrderResult,
  type GatewayPayment,
  type GatewayPaymentLink,
  type GatewayPaymentLinkRequest,
  type GatewayRefund,
  type GatewayRefundRequest,
  type GatewaySettlement,
  type GatewaySubscriptionInfo,
  type GatewaySubscriptionRequest,
  type GatewayTransfer,
  type GatewayTransferRequest,
  type PaymentGateway,
} from '../../domain/gateway';
import { type GatewayNotes } from '../../domain/notes';
import { MockGatewayState } from './mock-state';

export const MOCK_KEY_ID = 'rzp_test_mock';
export const MOCK_FEE_BASIS_POINTS = 200n;
const GST_ON_FEE_BASIS_POINTS = 1_800n;

function inWindow(date: Date, window: DateWindow): boolean {
  return date.getTime() >= window.from.getTime() && date.getTime() < window.to.getTime();
}

/** 2% fee plus 18% GST on the fee, like a typical Indian gateway (deterministic, half up). */
export function mockFee(amount: Money): { fee: Money; tax: Money } {
  const fee = amount.multiplyRational(MOCK_FEE_BASIS_POINTS, 10_000n, 'HALF_UP');
  return { fee, tax: fee.multiplyRational(GST_ON_FEE_BASIS_POINTS, 10_000n, 'HALF_UP') };
}

/**
 * The default gateway for local development and tests: deterministic ids, everything in memory,
 * refunds and transfers processed at once, and checkout completed through `MockWebhookSimulator`.
 */
export class MockPaymentGateway implements PaymentGateway {
  readonly provider = 'mock' as const;
  readonly supportsLive = true;
  readonly state: MockGatewayState;

  constructor(clock: Clock, state?: MockGatewayState) {
    this.state = state ?? new MockGatewayState(clock);
  }

  describeCheckout(request: {
    readonly orderId: string;
    readonly amount: Money;
    readonly notes: GatewayNotes;
    readonly display: CheckoutDisplay;
  }): Result<CheckoutDescriptor, DomainError> {
    return ok(buildCheckoutDescriptor({ provider: this.provider, keyId: MOCK_KEY_ID, ...request }));
  }

  createOrder(request: GatewayOrderRequest): AsyncResult<GatewayOrderResult> {
    const id = this.state.nextId('order');
    this.state.orders.set(id, {
      id,
      amount: request.amount,
      receipt: request.receipt,
      notes: request.notes,
      status: 'created',
      createdAt: this.state.clock.now(),
    });
    const checkout = this.describeCheckout({ orderId: id, ...request });
    if (!checkout.ok) return Promise.resolve(checkout);
    return Promise.resolve(
      ok({ gatewayOrderId: id, amount: request.amount, checkout: checkout.value }),
    );
  }

  capturePayment(gatewayPaymentId: string, amount: Money): AsyncResult<GatewayPayment> {
    const record = this.state.payments.get(gatewayPaymentId);
    if (!record)
      return Promise.resolve(err(PaymentErrors.GatewayRejected({ reason: 'unknown payment' })));
    if (record.payment.status !== 'authorized' || !record.payment.amount.equals(amount)) {
      return Promise.resolve(
        err(PaymentErrors.GatewayRejected({ reason: 'payment cannot be captured' })),
      );
    }
    record.payment = { ...record.payment, status: 'captured', capturedAt: this.state.clock.now() };
    return Promise.resolve(ok(record.payment));
  }

  fetchPayment(gatewayPaymentId: string): AsyncResult<GatewayPayment> {
    const record = this.state.payments.get(gatewayPaymentId);
    return Promise.resolve(
      record
        ? ok(record.payment)
        : err(PaymentErrors.GatewayRejected({ reason: 'unknown payment' })),
    );
  }

  listPayments(window: DateWindow): AsyncResult<readonly GatewayPayment[]> {
    return Promise.resolve(
      ok(
        [...this.state.payments.values()]
          .map((r) => r.payment)
          .filter((p) => inWindow(p.createdAt, window)),
      ),
    );
  }

  createPaymentLink(request: GatewayPaymentLinkRequest): AsyncResult<GatewayPaymentLink> {
    const id = this.state.nextId('plink');
    const link = {
      gatewayLinkId: id,
      shortUrl: `https://pay.mock.pravah.local/${id}`,
      amount: request.amount,
      status: 'created' as const,
      expiresAt: request.expiresAt,
      notes: request.notes,
    };
    this.state.links.set(id, link);
    return Promise.resolve(ok(link));
  }

  cancelPaymentLink(gatewayLinkId: string): AsyncResult<GatewayPaymentLink> {
    const link = this.state.links.get(gatewayLinkId);
    if (!link) {
      // Created by another process's mock: nothing to remember, the cancellation simply succeeds.
      return Promise.resolve(
        ok({
          gatewayLinkId,
          shortUrl: `https://pay.mock.pravah.local/${gatewayLinkId}`,
          amount: Money.zero('INR'),
          status: 'cancelled',
          expiresAt: null,
        }),
      );
    }
    if (link.status === 'created')
      this.state.links.set(gatewayLinkId, { ...link, status: 'cancelled' });
    return Promise.resolve(ok(this.state.links.get(gatewayLinkId) ?? link));
  }

  createRefund(request: GatewayRefundRequest): AsyncResult<GatewayRefund> {
    const record = this.state.payments.get(request.gatewayPaymentId);
    if (!record) return Promise.resolve(ok(this.refundOfUnknown(request)));
    if (record.payment.status === 'failed' || record.payment.status === 'created') {
      return Promise.resolve(
        err(PaymentErrors.GatewayRejected({ reason: 'payment is not captured' })),
      );
    }
    const left = record.payment.amount.subtract(record.payment.refunded);
    if (!request.amount.isPositive() || request.amount.greaterThan(left)) {
      return Promise.resolve(
        err(PaymentErrors.GatewayRejected({ reason: 'refund exceeds the amount left' })),
      );
    }
    const refunded = record.payment.refunded.add(request.amount);
    record.payment = {
      ...record.payment,
      refunded,
      status: refunded.equals(record.payment.amount) ? 'refunded' : record.payment.status,
    };
    const refund = {
      gatewayRefundId: this.state.nextId('rfnd'),
      gatewayPaymentId: request.gatewayPaymentId,
      amount: request.amount,
      status: 'processed' as const,
      processedAt: this.state.clock.now(),
      notes: request.notes,
    };
    this.state.refunds.set(refund.gatewayRefundId, refund);
    return Promise.resolve(ok(refund));
  }

  createSubscription(request: GatewaySubscriptionRequest): AsyncResult<GatewaySubscriptionInfo> {
    const id = this.state.nextId('sub');
    const subscription = {
      gatewaySubscriptionId: id,
      gatewayPlanId: request.gatewayPlanId,
      status: 'created' as const,
      shortUrl: `https://pay.mock.pravah.local/${id}`,
      currentStart: null,
      currentEnd: null,
      notes: request.notes,
    };
    this.state.subscriptions.set(id, subscription);
    return Promise.resolve(ok(subscription));
  }

  cancelSubscription(
    gatewaySubscriptionId: string,
    atCycleEnd: boolean,
  ): AsyncResult<GatewaySubscriptionInfo> {
    const subscription = this.state.subscriptions.get(gatewaySubscriptionId);
    if (!subscription) {
      return Promise.resolve(
        err(PaymentErrors.GatewayRejected({ reason: 'unknown subscription' })),
      );
    }
    // Cancelling at the cycle end keeps it charging until then, as Razorpay does.
    const next = atCycleEnd ? subscription : { ...subscription, status: 'cancelled' as const };
    this.state.subscriptions.set(gatewaySubscriptionId, next);
    return Promise.resolve(ok(next));
  }

  createTransfer(request: GatewayTransferRequest): AsyncResult<GatewayTransfer> {
    const record = this.state.payments.get(request.gatewayPaymentId);
    if (!record) return Promise.resolve(ok(this.transferOfUnknown(request)));
    if (record.payment.status !== 'captured') {
      return Promise.resolve(
        err(PaymentErrors.GatewayRejected({ reason: 'payment is not captured' })),
      );
    }
    const moved = Money.sum(
      [...this.state.transfers.values()]
        .filter((t) => t.gatewayPaymentId === request.gatewayPaymentId && t.status !== 'reversed')
        .map((t) => t.amount),
      request.amount.currency,
    );
    if (moved.add(request.amount).greaterThan(record.payment.amount)) {
      return Promise.resolve(
        err(PaymentErrors.GatewayRejected({ reason: 'transfer exceeds the payment' })),
      );
    }
    const transfer = {
      gatewayTransferId: this.state.nextId('trf'),
      gatewayPaymentId: request.gatewayPaymentId,
      linkedAccountId: request.linkedAccountId,
      amount: request.amount,
      status: 'processed' as const,
      processedAt: this.state.clock.now(),
      notes: request.notes,
    };
    this.state.transfers.set(transfer.gatewayTransferId, transfer);
    return Promise.resolve(ok(transfer));
  }

  /** One settlement per window: every captured payment in it, net of the gateway fee and GST. */
  listSettlements(window: DateWindow): AsyncResult<readonly GatewaySettlement[]> {
    const captured = [...this.state.payments.values()]
      .map((r) => r.payment)
      .filter((p) => p.capturedAt !== null && inWindow(p.capturedAt, window));
    const first = captured[0];
    if (first === undefined) return Promise.resolve(ok([]));
    const currency = first.amount.currency;
    const gross = Money.sum(
      captured.map((p) => p.amount),
      currency,
    );
    const fees = Money.sum(
      captured.map((p) => p.fee ?? Money.zero(currency)),
      currency,
    );
    const tax = Money.sum(
      captured.map((p) => p.tax ?? Money.zero(currency)),
      currency,
    );
    return Promise.resolve(
      ok([
        {
          providerSettlementId: `setl_mock_${window.from.toISOString().slice(0, 10).replaceAll('-', '')}`,
          amount: gross.subtract(fees).subtract(tax),
          fees,
          tax,
          status: 'processed',
          utr: null,
          settledAt: window.to,
          gatewayPaymentIds: captured.map((p) => p.gatewayPaymentId),
        },
      ]),
    );
  }

  /**
   * A payment captured by another process's mock (each web request builds its own module): the mock
   * keeps no record of it, so it trusts the caller. Payments' own tables enforce the refund cap and
   * the one-transfer rule under row locks, so nothing here can over-refund.
   */
  private refundOfUnknown(request: GatewayRefundRequest): GatewayRefund & { notes: GatewayNotes } {
    const refund = {
      gatewayRefundId: this.state.nextId('rfnd'),
      gatewayPaymentId: request.gatewayPaymentId,
      amount: request.amount,
      status: 'processed' as const,
      processedAt: this.state.clock.now(),
      notes: request.notes,
    };
    this.state.refunds.set(refund.gatewayRefundId, refund);
    return refund;
  }

  private transferOfUnknown(
    request: GatewayTransferRequest,
  ): GatewayTransfer & { notes: GatewayNotes } {
    const transfer = {
      gatewayTransferId: this.state.nextId('trf'),
      gatewayPaymentId: request.gatewayPaymentId,
      linkedAccountId: request.linkedAccountId,
      amount: request.amount,
      status: 'processed' as const,
      processedAt: this.state.clock.now(),
      notes: request.notes,
    };
    this.state.transfers.set(transfer.gatewayTransferId, transfer);
    return transfer;
  }
}
