import { err, ok, type AsyncResult, type Money } from '@pravah/kernel';
import { type GatewaySubscriptionStatus, type PaymentMethod } from '../../domain/constants';
import { PaymentErrors } from '../../domain/errors';
import {
  type GatewayPayment,
  type PaymentSimulator,
  type SimulatedWebhook,
  type WebhookVerifier,
} from '../../domain/gateway';
import { type GatewayNotes } from '../../domain/notes';
import { toUnix } from '../razorpay/entities';
import { mockFee, type MockPaymentGateway } from './mock-gateway';

function minor(money: Money): number {
  const value = Number(money.amount);
  if (!Number.isSafeInteger(value))
    throw new RangeError(`amount out of range: ${money.toString()}`);
  return value;
}

function notesJson(notes: GatewayNotes): Record<string, string> | never[] {
  return Object.keys(notes).length === 0 ? [] : { ...notes };
}

function paymentEntity(payment: GatewayPayment) {
  return {
    id: payment.gatewayPaymentId,
    entity: 'payment',
    amount: minor(payment.amount),
    currency: payment.amount.currency.code,
    status: payment.status,
    order_id: payment.gatewayOrderId,
    method: payment.method,
    amount_refunded: minor(payment.refunded),
    fee: payment.fee === null ? null : minor(payment.fee),
    tax: payment.tax === null ? null : minor(payment.tax),
    notes: notesJson(payment.notes),
    error_description: payment.failureReason,
    error_reason: payment.failureReason === null ? null : 'payment_failed',
    created_at: toUnix(payment.createdAt),
  };
}

/**
 * Plays the gateway's side of the mock: records what a payer did and returns the webhook Razorpay
 * would send (same JSON shape, signed with the mock webhook secret, `id` in the body).
 */
export class MockWebhookSimulator implements PaymentSimulator {
  constructor(
    private readonly gateway: MockPaymentGateway,
    private readonly webhookSecret: string,
    private readonly verifier: WebhookVerifier,
  ) {}

  /** Completes (or fails) checkout for an order. */
  async simulate(input: {
    readonly gatewayOrderId: string;
    readonly amount: Money;
    readonly notes: GatewayNotes;
    readonly outcome: 'captured' | 'failed';
    readonly method: PaymentMethod;
  }): AsyncResult<SimulatedWebhook> {
    const state = this.gateway.state;
    const charges = input.outcome === 'captured' ? mockFee(input.amount) : null;
    const payment = state.addPayment({
      orderId: input.gatewayOrderId,
      amount: input.amount,
      status: input.outcome,
      method: input.method,
      fee: charges?.fee ?? null,
      tax: charges?.tax ?? null,
      notes: input.notes,
    });
    const order = state.orders.get(input.gatewayOrderId);
    if (order) order.status = input.outcome === 'captured' ? 'paid' : 'attempted';
    return ok(await this.event(`payment.${input.outcome}`, { payment: paymentEntity(payment) }));
  }

  /** The customer paid a payment link. */
  async payLink(
    gatewayLinkId: string,
    method: PaymentMethod = 'upi',
  ): AsyncResult<SimulatedWebhook> {
    const state = this.gateway.state;
    const link = state.links.get(gatewayLinkId);
    if (link?.status !== 'created')
      return err(PaymentErrors.GatewayRejected({ reason: 'link not payable' }));
    const charges = mockFee(link.amount);
    const payment = state.addPayment({
      orderId: state.nextId('order'),
      amount: link.amount,
      status: 'captured',
      method,
      fee: charges.fee,
      tax: charges.tax,
      notes: link.notes,
      linkId: gatewayLinkId,
    });
    state.links.set(gatewayLinkId, { ...link, status: 'paid' });
    return ok(
      await this.event('payment_link.paid', {
        payment_link: {
          id: gatewayLinkId,
          amount: minor(link.amount),
          currency: link.amount.currency.code,
          status: 'paid',
          short_url: link.shortUrl,
          notes: notesJson(link.notes),
        },
        payment: paymentEntity(payment),
      }),
    );
  }

  /** The gateway charged a subscription cycle. */
  async chargeSubscription(
    gatewaySubscriptionId: string,
    amount: Money,
  ): AsyncResult<SimulatedWebhook> {
    const state = this.gateway.state;
    const subscription = state.subscriptions.get(gatewaySubscriptionId);
    if (!subscription)
      return err(PaymentErrors.GatewayRejected({ reason: 'unknown subscription' }));
    const charges = mockFee(amount);
    const payment = state.addPayment({
      orderId: null,
      amount,
      status: 'captured',
      method: 'card',
      fee: charges.fee,
      tax: charges.tax,
      notes: {},
      subscriptionId: gatewaySubscriptionId,
    });
    state.subscriptions.set(gatewaySubscriptionId, { ...subscription, status: 'active' });
    return ok(
      await this.event('subscription.charged', {
        subscription: this.subscriptionEntity(gatewaySubscriptionId, 'active'),
        payment: paymentEntity(payment),
      }),
    );
  }

  /** A subscription changed status (`pending` and `halted` are dunning signals). */
  async subscriptionStatus(
    gatewaySubscriptionId: string,
    status: GatewaySubscriptionStatus,
  ): AsyncResult<SimulatedWebhook> {
    const subscription = this.gateway.state.subscriptions.get(gatewaySubscriptionId);
    if (!subscription)
      return err(PaymentErrors.GatewayRejected({ reason: 'unknown subscription' }));
    this.gateway.state.subscriptions.set(gatewaySubscriptionId, { ...subscription, status });
    return ok(
      await this.event(`subscription.${status}`, {
        subscription: this.subscriptionEntity(gatewaySubscriptionId, status),
      }),
    );
  }

  /** The gateway reports a refund (for example one made on its dashboard). */
  async refund(input: {
    readonly gatewayPaymentId: string;
    readonly amount: Money;
    readonly outcome: 'processed' | 'failed';
    readonly notes?: GatewayNotes;
  }): AsyncResult<SimulatedWebhook> {
    const state = this.gateway.state;
    const record = state.payments.get(input.gatewayPaymentId);
    if (!record) return err(PaymentErrors.GatewayRejected({ reason: 'unknown payment' }));
    const id = state.nextId('rfnd');
    return ok(
      await this.event(`refund.${input.outcome}`, {
        refund: {
          id,
          entity: 'refund',
          amount: minor(input.amount),
          currency: input.amount.currency.code,
          payment_id: input.gatewayPaymentId,
          status: input.outcome,
          notes: notesJson(input.notes ?? {}),
          created_at: toUnix(state.clock.now()),
        },
        payment: paymentEntity(record.payment),
      }),
    );
  }

  /** The gateway reports a Route transfer's outcome. */
  async transfer(
    gatewayTransferId: string,
    outcome: 'processed' | 'failed' | 'reversed',
  ): AsyncResult<SimulatedWebhook> {
    const transfer = this.gateway.state.transfers.get(gatewayTransferId);
    if (!transfer) return err(PaymentErrors.GatewayRejected({ reason: 'unknown transfer' }));
    this.gateway.state.transfers.set(gatewayTransferId, { ...transfer, status: outcome });
    return ok(
      await this.event(`transfer.${outcome}`, {
        transfer: {
          id: gatewayTransferId,
          entity: 'transfer',
          status: outcome,
          source: transfer.gatewayPaymentId,
          recipient: transfer.linkedAccountId,
          amount: minor(transfer.amount),
          currency: transfer.amount.currency.code,
          notes: notesJson(transfer.notes),
          processed_at: toUnix(this.gateway.state.clock.now()),
          error:
            outcome === 'failed'
              ? { description: 'Linked account is not active', reason: 'account_inactive' }
              : null,
        },
      }),
    );
  }

  private subscriptionEntity(id: string, status: string) {
    const subscription = this.gateway.state.subscriptions.get(id);
    return {
      id,
      entity: 'subscription',
      plan_id: subscription?.gatewayPlanId ?? 'plan_mock',
      status,
      short_url: subscription?.shortUrl ?? null,
      notes: notesJson(subscription?.notes ?? {}),
    };
  }

  private async event(type: string, entities: Record<string, unknown>): Promise<SimulatedWebhook> {
    const state = this.gateway.state;
    const eventId = state.nextId('evt');
    const rawBody = JSON.stringify({
      id: eventId,
      entity: 'event',
      account_id: 'acc_mock_platform',
      event: type,
      contains: Object.keys(entities),
      payload: Object.fromEntries(
        Object.entries(entities).map(([key, value]) => [key, { entity: value }]),
      ),
      created_at: toUnix(state.clock.now()),
    });
    return { rawBody, signature: await this.verifier.sign(rawBody, this.webhookSecret), eventId };
  }
}
