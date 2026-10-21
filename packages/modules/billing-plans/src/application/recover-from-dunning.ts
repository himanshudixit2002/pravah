import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { RecoverFromDunningInputSchema, type RecoverFromDunningInput } from '../contracts/inputs';
import { toSubscriptionDto } from '../contracts/mappers';
import { type SubscriptionRepository } from '../domain/ports';
import { requireOperator } from './authorization';
import { parseInput } from './deps';
import { type DunningOutput } from './mark-past-due';

/** The outstanding platform invoice was settled outside RecordPlatformPayment: end dunning. */
export class RecoverFromDunningUseCase {
  constructor(private readonly subscriptions: SubscriptionRepository) {}

  async execute(input: RecoverFromDunningInput, ctx: ActorContext): AsyncResult<DunningOutput> {
    const parsed = parseInput(RecoverFromDunningInputSchema, input);
    if (!parsed.ok) return parsed;
    const allowed = requireOperator(ctx);
    if (!allowed.ok) return allowed;
    const result = await this.subscriptions.recover({
      organizationId: asId<'OrganizationId'>(parsed.value.organizationId),
      actorId: ctx.actorId,
      correlationId: ctx.correlationId,
    });
    if (!result.ok) return result;
    return ok({
      subscription: toSubscriptionDto(result.value.subscription.snapshot()),
      changed: result.value.changed,
    });
  }
}
