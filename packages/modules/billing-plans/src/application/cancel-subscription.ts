import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { CancelSubscriptionInputSchema, type CancelSubscriptionInput } from '../contracts/inputs';
import { toSubscriptionDto } from '../contracts/mappers';
import { type SubscriptionDto } from '../contracts/schemas';
import { type SubscriptionRepository } from '../domain/ports';
import { requireBillingManager, resolveOrganization } from './authorization';
import { loadSubscription, parseInput } from './deps';

/** Cancels at the end of the current period (or trial); the organization keeps access until then. */
export class CancelSubscriptionUseCase {
  constructor(private readonly subscriptions: SubscriptionRepository) {}

  async execute(input: CancelSubscriptionInput, ctx: ActorContext): AsyncResult<SubscriptionDto> {
    const parsed = parseInput(CancelSubscriptionInputSchema, input);
    if (!parsed.ok) return parsed;
    const org = resolveOrganization(ctx, null);
    if (!org.ok) return org;
    const allowed = requireBillingManager(ctx);
    if (!allowed.ok) return allowed;
    const subscription = await loadSubscription(this.subscriptions, org.value);
    if (!subscription.ok) return subscription;
    const result = await this.subscriptions.cancel({
      organizationId: org.value,
      expectedVersion: parsed.value.expectedVersion ?? subscription.value.version,
      actorId: ctx.actorId,
      correlationId: ctx.correlationId,
    });
    if (!result.ok) return result;
    return ok(toSubscriptionDto(result.value.subscription.snapshot()));
  }
}
