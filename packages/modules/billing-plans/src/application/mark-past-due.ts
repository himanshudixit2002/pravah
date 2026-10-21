import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { MarkPastDueInputSchema, type MarkPastDueInput } from '../contracts/inputs';
import { toSubscriptionDto } from '../contracts/mappers';
import { type SubscriptionDto } from '../contracts/schemas';
import { type SubscriptionRepository } from '../domain/ports';
import { requireOperator } from './authorization';
import { parseInput } from './deps';

export interface DunningOutput {
  readonly subscription: SubscriptionDto;
  readonly changed: boolean;
}

/** A platform payment failed: start dunning with a grace period during which access continues. */
export class MarkPastDueUseCase {
  constructor(private readonly subscriptions: SubscriptionRepository) {}

  async execute(input: MarkPastDueInput, ctx: ActorContext): AsyncResult<DunningOutput> {
    const parsed = parseInput(MarkPastDueInputSchema, input);
    if (!parsed.ok) return parsed;
    const allowed = requireOperator(ctx);
    if (!allowed.ok) return allowed;
    const result = await this.subscriptions.markPastDue({
      organizationId: asId<'OrganizationId'>(parsed.value.organizationId),
      graceDays: parsed.value.graceDays,
      actorId: ctx.actorId,
      correlationId: ctx.correlationId,
    });
    if (!result.ok) return result;
    if (result.value.changed) {
      ctx.logger.info('subscription past due', {
        organizationId: parsed.value.organizationId,
        reason: parsed.value.reason ?? null,
      });
    }
    return ok({
      subscription: toSubscriptionDto(result.value.subscription.snapshot()),
      changed: result.value.changed,
    });
  }
}
