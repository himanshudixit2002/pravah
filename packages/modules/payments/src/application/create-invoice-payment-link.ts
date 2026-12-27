import {
  asId,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type OrganizationId,
} from '@pravah/kernel';
import { type PaymentLinkResultDto } from '../contracts/dtos';
import { CreateInvoicePaymentLinkInputSchema } from '../contracts/inputs';
import { PaymentErrors } from '../domain/errors';
import { canCollect, type GatewayAccount } from '../domain/gateway-account';
import { PRAVAH_NOTES } from '../domain/notes';
import { Payment } from '../domain/payment';
import { createPaymentIntent, sameIntent } from '../domain/payment-intent';
import { notesOf } from './checkout';
import { moneyFromInput, parseInput, type PaymentsDeps } from './deps';
import { toLinkDto } from './dto';
import { amountToCollect, resolvePayableTarget } from './payable-target';

const DAY_MS = 86_400_000;

/**
 * A hosted payment page for an invoice's outstanding amount (or part of it). The link and its
 * `created` payment are stored together (`payments_create_link`); the payment is settled by the
 * `payment_link.paid` / `payment.captured` webhooks like any order. Idempotent by key.
 */
export class CreateInvoicePaymentLinkUseCase {
  constructor(private readonly deps: PaymentsDeps) {}

  async execute(raw: unknown, ctx: ActorContext): AsyncResult<PaymentLinkResultDto> {
    const input = parseInput(CreateInvoicePaymentLinkInputSchema, raw);
    if (!input.ok) return input;
    const request = input.value;
    const organizationId = asId<'OrganizationId'>(request.organizationId);
    const target = await resolvePayableTarget(
      this.deps,
      {
        organizationId,
        flow: 'business_collection',
        referenceType: 'invoice',
        referenceId: request.invoiceId,
        customerId: null,
        payer: 'member',
        statedAmount: null,
      },
      ctx,
    );
    if (!target.ok) return target;
    const stated = request.amount === undefined ? null : moneyFromInput(request.amount);
    if (stated !== null && !stated.ok) return stated;
    const amount = amountToCollect(target.value, stated === null ? null : stated.value);
    if (!amount.ok) return amount;
    const intent = createPaymentIntent({
      organizationId,
      flow: 'business_collection',
      referenceType: 'invoice',
      referenceId: request.invoiceId,
      amount: amount.value,
      customerId: target.value.customerId,
      description: request.description ?? target.value.description,
      metadata: {},
      idempotencyKey: request.idempotencyKey,
    });
    if (!intent.ok) return intent;
    const existing = await this.repeat(organizationId, request.idempotencyKey);
    if (!existing.ok) return existing;
    if (existing.value !== null) {
      const [payment, link] = existing.value;
      if (!sameIntent(payment.props, intent.value)) {
        return err(PaymentErrors.IdempotencyKeyReused({ paymentId: payment.id }));
      }
      return ok({ link: toLinkDto(link), created: false });
    }
    const account = await this.deps.accounts.find(organizationId);
    if (!account.ok) return account;
    if (!canCollect(account.value))
      return err(PaymentErrors.CollectionsNotActive({ organizationId }));
    return this.create(
      intent.value,
      account.value,
      target.value.prefill,
      request.expiresInDays,
      ctx,
    );
  }

  private async repeat(organizationId: OrganizationId, key: string) {
    const payment = await this.deps.payments.findByIdempotencyKey(organizationId, key);
    if (!payment.ok) return payment;
    if (payment.value === null) return ok(null);
    const link = await this.deps.links.findByPayment(payment.value.id);
    if (!link.ok) return link;
    if (link.value === null) {
      // The key was used for a checkout order, not a link.
      return err(PaymentErrors.IdempotencyKeyReused({ paymentId: payment.value.id }));
    }
    return ok([payment.value, link.value] as const);
  }

  private async create(
    intent: Parameters<typeof Payment.create>[0]['intent'],
    account: GatewayAccount | null,
    customer: { name: string | null; email: string | null; contact: string | null },
    expiresInDays: number | undefined,
    ctx: ActorContext,
  ): AsyncResult<PaymentLinkResultDto> {
    const gateway = await this.deps.gateways.forAccount(account);
    if (!gateway.ok) return gateway;
    const now = ctx.clock.now();
    const linkId = this.deps.ids.next<'PaymentLinkId'>();
    const payment = Payment.create({
      id: this.deps.ids.next<'PaymentId'>(),
      intent,
      provider: gateway.value.provider,
      collectionMode: account?.mode ?? null,
      gatewayOrderId: null,
      at: now,
    });
    const days = expiresInDays ?? this.deps.config.defaultLinkExpiryDays;
    const expiresAt = new Date(now.getTime() + days * DAY_MS);
    const created = await gateway.value.createPaymentLink({
      amount: intent.amount,
      description: intent.description ?? 'Invoice payment',
      customer,
      notes: { ...notesOf(payment), [PRAVAH_NOTES.linkId]: linkId },
      expiresAt,
      referenceId: linkId,
    });
    if (!created.ok) return created;
    const saved = await this.deps.links.create({
      link: {
        id: linkId,
        invoiceId: asId(intent.referenceId),
        gatewayLinkId: created.value.gatewayLinkId,
        shortUrl: created.value.shortUrl,
        expiresAt: created.value.expiresAt ?? expiresAt,
      },
      payment,
      actorId: ctx.actorId,
      correlationId: ctx.correlationId,
    });
    if (!saved.ok) return saved;
    return ok({ link: toLinkDto(saved.value.link), created: saved.value.created });
  }
}
