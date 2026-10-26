import {
  ok,
  requireActor,
  type ActorContext,
  type AsyncResult,
  type OrganizationId,
} from '@pravah/kernel';
import { FollowInputSchema, type FollowInput, type FollowStateDto } from '../contracts/follows';
import { pendingEvent } from '../domain/pending-event';
import { type MarketplaceDeps } from './deps';
import { stampEvents } from './events';
import { parseInput } from './validate';

/** Stops following; only an existing follow raises `BusinessUnfollowed`. */
export class UnfollowBusinessUseCase {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'follows' | 'publisher' | 'ids'>) {}

  async execute(input: FollowInput, ctx: ActorContext): AsyncResult<FollowStateDto> {
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const parsed = parseInput(FollowInputSchema, input);
    if (!parsed.ok) return parsed;
    const organizationId = parsed.value.organizationId as OrganizationId;
    const removed = await this.deps.follows.unfollow(user.value, organizationId);
    if (!removed.ok) return removed;
    if (removed.value) {
      await this.deps.publisher.publish(
        stampEvents(
          [pendingEvent('BusinessUnfollowed', { organizationId, userId: user.value })],
          ctx,
          this.deps.ids,
          organizationId,
        ),
      );
    }
    return ok({ organizationId, following: false, changed: removed.value });
  }
}
