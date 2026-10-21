import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { RenewSubscriptionInputSchema, type RenewSubscriptionInput } from '../contracts/inputs';
import { toBillingInvoiceDto, toSubscriptionDto } from '../contracts/mappers';
import { type RenewalResultDto } from '../contracts/schemas';
import { type SubscriptionRepository } from '../domain/ports';
import { requireOperator } from './authorization';
import { parseInput } from './deps';

/** One renewal step for one subscription (job / operator only): trial end, renewal, downgrade, expiry. */
export class RenewSubscriptionUseCase {
  constructor(private readonly subscriptions: SubscriptionRepository) {}

  async execute(input: RenewSubscriptionInput, ctx: ActorContext): AsyncResult<RenewalResultDto> {
    const parsed = parseInput(RenewSubscriptionInputSchema, input);
    if (!parsed.ok) return parsed;
    const allowed = requireOperator(ctx);
    if (!allowed.ok) return allowed;
    const result = await this.subscriptions.renew({
      subscriptionId: asId<'SubscriptionId'>(parsed.value.subscriptionId),
      actorId: ctx.actorId,
      correlationId: ctx.correlationId,
    });
    if (!result.ok) return result;
    return ok({
      kind: result.value.kind,
      subscription: toSubscriptionDto(result.value.subscription.snapshot()),
      invoice: result.value.invoice === null ? null : toBillingInvoiceDto(result.value.invoice),
    });
  }
}
