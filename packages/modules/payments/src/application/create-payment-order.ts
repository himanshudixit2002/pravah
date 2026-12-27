import {
  asId,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type Money,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { type PaymentOrderDto } from '../contracts/dtos';
import { CreatePaymentOrderInputSchema } from '../contracts/inputs';
import { canCollect, type GatewayAccount } from '../domain/gateway-account';
import { PaymentErrors } from '../domain/errors';
import { type PaymentGateway } from '../domain/gateway';
import { Payment } from '../domain/payment';
import { createPaymentIntent, sameIntent, type PaymentIntent } from '../domain/payment-intent';
import { checkoutDisplay, describeCheckout, notesOf } from './checkout';
import { moneyFromInput, parseInput, type PaymentsDeps } from './deps';
import { toCheckoutDto, toPaymentDto } from './dto';
import { amountToCollect, resolvePayableTarget, type PayableTarget } from './payable-target';

/**
 * Creates a gateway order server-side and stores the payment `created` (`payments_create_order`).
 * The amount comes from the owning module (sales outstanding, billing invoice total); a repeated
 * idempotency key returns the first order. Secrets never leave the gateway adapter: the result
 * carries a checkout descriptor with the public key id only.
 */
export class CreatePaymentOrderUseCase {
  constructor(private readonly deps: PaymentsDeps) {}

  async execute(raw: unknown, ctx: ActorContext): AsyncResult<PaymentOrderDto> {
    const input = parseInput(CreatePaymentOrderInputSchema, raw);
    if (!input.ok) return input;
    const request = input.value;
    const organizationId = asId<'OrganizationId'>(request.organizationId);
    const stated = request.amount === undefined ? null : moneyFromInput(request.amount);
    if (stated !== null && !stated.ok) return stated;
    const target = await resolvePayableTarget(
      this.deps,
      {
        organizationId,
        flow: request.flow,
        referenceType: request.referenceType,
        referenceId: request.referenceId,
        customerId: request.customerId ? asId<'CustomerId'>(request.customerId) : null,
        payer: request.payer,
        statedAmount: stated === null ? null : stated.value,
      },
      ctx,
    );
    if (!target.ok) return target;
    const amount = this.amountFor(
      request.flow,
      target.value,
      stated === null ? null : stated.value,
    );
    if (!amount.ok) return amount;
    const intent = createPaymentIntent({
      organizationId,
      flow: request.flow,
      referenceType: request.referenceType,
      referenceId: request.referenceId,
      amount: amount.value,
      customerId: target.value.customerId,
      description: request.description ?? target.value.description,
      metadata: request.metadata ?? {},
      idempotencyKey: request.idempotencyKey,
    });
    if (!intent.ok) return intent;
    const prefill = {
      name: request.prefill?.name ?? target.value.prefill.name,
      email: request.prefill?.email ?? target.value.prefill.email,
      contact: request.prefill?.contact ?? target.value.prefill.contact,
    };
    const existing = await this.deps.payments.findByIdempotencyKey(
      organizationId,
      request.idempotencyKey,
    );
    if (!existing.ok) return existing;
    if (existing.value !== null) return this.repeat(existing.value, intent.value, prefill);
    return this.create(intent.value, target.value, prefill, ctx);
  }

  /** Platform invoices are settled in full; business documents may be paid in part. */
  private amountFor(flow: PaymentIntent['flow'], target: PayableTarget, stated: Money | null) {
    if (flow === 'platform_billing' && stated !== null && !stated.equals(target.due)) {
      return err(
        PaymentErrors.AmountMismatch({ expected: target.due.toJSON(), received: stated.toJSON() }),
      );
    }
    return amountToCollect(target, stated);
  }

  private async repeat(
    payment: Payment,
    intent: PaymentIntent,
    prefill: PaymentOrderDto['checkout']['prefill'],
  ): AsyncResult<PaymentOrderDto> {
    if (!sameIntent(payment.props, intent)) {
      return err(PaymentErrors.IdempotencyKeyReused({ paymentId: payment.id }));
    }
    const checkout = await describeCheckout(this.deps, payment, prefill);
    if (!checkout.ok) return checkout;
    return ok({
      payment: toPaymentDto(payment),
      checkout: toCheckoutDto(checkout.value),
      created: false,
    });
  }

  private async create(
    intent: PaymentIntent,
    target: PayableTarget,
    prefill: PaymentOrderDto['checkout']['prefill'],
    ctx: ActorContext,
  ): AsyncResult<PaymentOrderDto> {
    const account = await this.collectionAccount(intent.organizationId, intent.flow);
    if (!account.ok) return account;
    // Route collections and platform billing use the platform account; connected ones their own.
    const resolved: Result<PaymentGateway> =
      account.value === null
        ? ok(this.deps.gateways.platform())
        : await this.deps.gateways.forAccount(account.value);
    if (!resolved.ok) return resolved;
    const draft = Payment.create({
      id: this.deps.ids.next<'PaymentId'>(),
      intent,
      provider: resolved.value.provider,
      collectionMode: account.value?.mode ?? null,
      gatewayOrderId: null,
      at: ctx.clock.now(),
    });
    const order = await resolved.value.createOrder({
      amount: intent.amount,
      receipt: draft.id,
      notes: notesOf(draft),
      display: checkoutDisplay(draft, account.value, prefill, this.deps),
    });
    if (!order.ok) return order;
    const saved = await this.deps.payments.create({
      payment: Payment.rehydrate({ ...draft.props, gatewayOrderId: order.value.gatewayOrderId }),
      onBehalfOfCustomer: target.onBehalfOfCustomer,
      actorId: ctx.actorId,
      correlationId: ctx.correlationId,
    });
    if (!saved.ok) return saved;
    // A concurrent request with the same key won the insert: answer with its order.
    if (!saved.value.created) return this.repeat(saved.value.payment, intent, prefill);
    return ok({
      payment: toPaymentDto(saved.value.payment),
      checkout: toCheckoutDto(order.value.checkout),
      created: true,
    });
  }

  /** Business collections need an active collection account; platform billing never does. */
  private async collectionAccount(
    organizationId: OrganizationId,
    flow: PaymentIntent['flow'],
  ): AsyncResult<GatewayAccount | null> {
    if (flow === 'platform_billing') return ok(null);
    // Authorized above (member permission or the customer's own invoice); a customer cannot read
    // the account under RLS, so checkout reads it server-side.
    const account = await this.deps.accounts.findForCheckout(organizationId);
    if (!account.ok) return account;
    if (!canCollect(account.value)) {
      return err(PaymentErrors.CollectionsNotActive({ organizationId }));
    }
    return account;
  }
}
