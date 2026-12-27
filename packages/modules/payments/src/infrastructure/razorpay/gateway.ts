import {
  err,
  ok,
  type AsyncResult,
  type DomainError,
  type Money,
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
import {
  collectionOf,
  RazorpayOrderSchema,
  RazorpayPaymentLinkSchema,
  RazorpayPaymentSchema,
  RazorpayRefundSchema,
  RazorpaySettlementSchema,
  RazorpaySubscriptionSchema,
  RazorpayTransferSchema,
  toUnix,
} from './entities';
import { RazorpayHttp, type FetchLike } from './http';
import {
  toGatewayLink,
  toGatewayPayment,
  toGatewayRefund,
  toGatewaySettlement,
  toGatewaySubscription,
  toGatewayTransfer,
} from './mappers';

/** Razorpay lists at most 100 items per page; a day of payments is read page by page. */
const PAGE_SIZE = 100;
const MAX_PAGES = 200;

export interface RazorpayGatewayOptions {
  readonly keyId: string;
  readonly keySecret: string;
  readonly fetch: FetchLike;
  readonly baseUrl?: string;
}

function minorNumber(money: Money): number {
  return Number(money.amount);
}

function compact<T extends Record<string, unknown>>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== null && v !== undefined),
  ) as Partial<T>;
}

/**
 * The real Razorpay adapter: orders, payments, refunds, payment links, subscriptions, Route
 * transfers and settlements over REST with Basic auth. The key secret stays in this object; callers
 * see only the public key id inside checkout descriptors.
 */
export class RazorpayGateway implements PaymentGateway {
  readonly provider = 'razorpay' as const;
  readonly supportsLive = true;
  private readonly http: RazorpayHttp;

  constructor(private readonly options: RazorpayGatewayOptions) {
    this.http = new RazorpayHttp(options);
  }

  describeCheckout(request: {
    readonly orderId: string;
    readonly amount: Money;
    readonly notes: GatewayNotes;
    readonly display: CheckoutDisplay;
  }): Result<CheckoutDescriptor, DomainError> {
    return ok(
      buildCheckoutDescriptor({ provider: this.provider, keyId: this.options.keyId, ...request }),
    );
  }

  async createOrder(request: GatewayOrderRequest): AsyncResult<GatewayOrderResult> {
    const order = await this.http.post(
      '/v1/orders',
      {
        amount: minorNumber(request.amount),
        currency: request.amount.currency.code,
        receipt: request.receipt.slice(0, 40),
        notes: request.notes,
      },
      RazorpayOrderSchema,
    );
    if (!order.ok) return order;
    const checkout = this.describeCheckout({ orderId: order.value.id, ...request });
    if (!checkout.ok) return checkout;
    return ok({ gatewayOrderId: order.value.id, amount: request.amount, checkout: checkout.value });
  }

  async capturePayment(gatewayPaymentId: string, amount: Money): AsyncResult<GatewayPayment> {
    const payment = await this.http.post(
      `/v1/payments/${encodeURIComponent(gatewayPaymentId)}/capture`,
      { amount: minorNumber(amount), currency: amount.currency.code },
      RazorpayPaymentSchema,
    );
    return payment.ok ? ok(toGatewayPayment(payment.value)) : payment;
  }

  async fetchPayment(gatewayPaymentId: string): AsyncResult<GatewayPayment> {
    const payment = await this.http.get(
      `/v1/payments/${encodeURIComponent(gatewayPaymentId)}`,
      {},
      RazorpayPaymentSchema,
    );
    return payment.ok ? ok(toGatewayPayment(payment.value)) : payment;
  }

  async listPayments(window: DateWindow): AsyncResult<readonly GatewayPayment[]> {
    const all: GatewayPayment[] = [];
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const batch = await this.http.get(
        '/v1/payments',
        {
          from: toUnix(window.from),
          to: toUnix(window.to) - 1,
          count: PAGE_SIZE,
          skip: page * PAGE_SIZE,
        },
        collectionOf(RazorpayPaymentSchema),
      );
      if (!batch.ok) return batch;
      all.push(...batch.value.items.map(toGatewayPayment));
      if (batch.value.items.length < PAGE_SIZE) break;
    }
    return ok(all);
  }

  async createPaymentLink(request: GatewayPaymentLinkRequest): AsyncResult<GatewayPaymentLink> {
    const link = await this.http.post(
      '/v1/payment_links',
      {
        amount: minorNumber(request.amount),
        currency: request.amount.currency.code,
        description: request.description,
        reference_id: request.referenceId.slice(0, 40),
        customer: compact({ ...request.customer }),
        notify: { sms: false, email: false },
        reminder_enable: false,
        notes: request.notes,
        ...(request.expiresAt === null ? {} : { expire_by: toUnix(request.expiresAt) }),
      },
      RazorpayPaymentLinkSchema,
    );
    return link.ok ? ok(toGatewayLink(link.value)) : link;
  }

  async cancelPaymentLink(gatewayLinkId: string): AsyncResult<GatewayPaymentLink> {
    const link = await this.http.post(
      `/v1/payment_links/${encodeURIComponent(gatewayLinkId)}/cancel`,
      {},
      RazorpayPaymentLinkSchema,
    );
    return link.ok ? ok(toGatewayLink(link.value)) : link;
  }

  async createRefund(request: GatewayRefundRequest): AsyncResult<GatewayRefund> {
    const refund = await this.http.post(
      `/v1/payments/${encodeURIComponent(request.gatewayPaymentId)}/refund`,
      {
        amount: minorNumber(request.amount),
        speed: 'normal',
        receipt: request.receipt.slice(0, 40),
        notes: request.notes,
        // Route: take the money back from the linked account by the same amount first.
        ...(request.reverseTransfers ? { reverse_all: 1 } : {}),
      },
      RazorpayRefundSchema,
    );
    return refund.ok ? ok(toGatewayRefund(refund.value)) : refund;
  }

  async createSubscription(
    request: GatewaySubscriptionRequest,
  ): AsyncResult<GatewaySubscriptionInfo> {
    const subscription = await this.http.post(
      '/v1/subscriptions',
      {
        plan_id: request.gatewayPlanId,
        total_count: request.totalCount,
        customer_notify: 1,
        notes: request.notes,
        ...(request.startAt === null ? {} : { start_at: toUnix(request.startAt) }),
      },
      RazorpaySubscriptionSchema,
    );
    return subscription.ok ? ok(toGatewaySubscription(subscription.value)) : subscription;
  }

  async cancelSubscription(
    gatewaySubscriptionId: string,
    atCycleEnd: boolean,
  ): AsyncResult<GatewaySubscriptionInfo> {
    const subscription = await this.http.post(
      `/v1/subscriptions/${encodeURIComponent(gatewaySubscriptionId)}/cancel`,
      { cancel_at_cycle_end: atCycleEnd ? 1 : 0 },
      RazorpaySubscriptionSchema,
    );
    return subscription.ok ? ok(toGatewaySubscription(subscription.value)) : subscription;
  }

  async createTransfer(request: GatewayTransferRequest): AsyncResult<GatewayTransfer> {
    const transfers = await this.http.post(
      `/v1/payments/${encodeURIComponent(request.gatewayPaymentId)}/transfers`,
      {
        transfers: [
          {
            account: request.linkedAccountId,
            amount: minorNumber(request.amount),
            currency: request.amount.currency.code,
            notes: request.notes,
            on_hold: 0,
          },
        ],
      },
      collectionOf(RazorpayTransferSchema),
    );
    if (!transfers.ok) return transfers;
    const first = transfers.value.items[0];
    if (first === undefined) {
      return err(
        PaymentErrors.GatewayRejected({
          reason: 'no transfer returned',
          gatewayPaymentId: request.gatewayPaymentId,
        }),
      );
    }
    return ok(toGatewayTransfer(first, request.gatewayPaymentId));
  }

  async listSettlements(window: DateWindow): AsyncResult<readonly GatewaySettlement[]> {
    const settlements = await this.http.get(
      '/v1/settlements',
      { from: toUnix(window.from), to: toUnix(window.to) - 1, count: PAGE_SIZE },
      collectionOf(RazorpaySettlementSchema),
    );
    return settlements.ok ? ok(settlements.value.items.map(toGatewaySettlement)) : settlements;
  }
}
