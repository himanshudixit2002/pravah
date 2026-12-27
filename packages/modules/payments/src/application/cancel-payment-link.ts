import { asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type PaymentLinkDto } from '../contracts/dtos';
import { CancelPaymentLinkInputSchema } from '../contracts/inputs';
import { PaymentErrors } from '../domain/errors';
import { type PaymentLink } from '../domain/payment-link';
import { requireCollector } from './access';
import { parseInput, type PaymentsDeps } from './deps';
import { toLinkDto } from './dto';

/**
 * Cancels an open link at the gateway, then here (the open payment is abandoned with it). A link the
 * gateway already reports paid is left alone: its webhook settles the payment.
 */
export async function cancelLink(
  deps: PaymentsDeps,
  link: PaymentLink,
  ctx: ActorContext,
): AsyncResult<PaymentLink> {
  if (link.status !== 'created') {
    return err(PaymentErrors.LinkNotActive({ linkId: link.id, status: link.status }));
  }
  const account = await deps.accounts.find(link.organizationId);
  if (!account.ok) return account;
  const gateway = await deps.gateways.forAccount(account.value);
  if (!gateway.ok) return gateway;
  const cancelled = await gateway.value.cancelPaymentLink(link.gatewayLinkId);
  if (!cancelled.ok) return cancelled;
  if (cancelled.value.status === 'paid') {
    return err(PaymentErrors.LinkNotActive({ linkId: link.id, status: 'paid' }));
  }
  return deps.links.cancel({
    linkId: link.id,
    actorId: ctx.actorId,
    correlationId: ctx.correlationId,
  });
}

export class CancelPaymentLinkUseCase {
  constructor(private readonly deps: PaymentsDeps) {}

  async execute(raw: unknown, ctx: ActorContext): AsyncResult<PaymentLinkDto> {
    const input = parseInput(CancelPaymentLinkInputSchema, raw);
    if (!input.ok) return input;
    const link = await this.deps.links.findById(asId(input.value.linkId));
    if (!link.ok) return link;
    if (link.value === null) return err(PaymentErrors.LinkNotFound({ linkId: input.value.linkId }));
    const allowed = requireCollector(ctx, link.value.organizationId);
    if (!allowed.ok) return allowed;
    const cancelled = await cancelLink(this.deps, link.value, ctx);
    return cancelled.ok ? ok(toLinkDto(cancelled.value)) : cancelled;
  }
}
