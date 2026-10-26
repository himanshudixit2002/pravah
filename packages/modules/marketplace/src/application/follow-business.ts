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

/**
 * A signed-in customer follows a listed business. Following twice is a no-op: only a new follow
 * raises `BusinessFollowed` (the SQL function appends it in the same transaction in production).
 */
export class FollowBusinessUseCase {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'follows' | 'publisher' | 'ids'>) {}

  async execute(input: FollowInput, ctx: ActorContext): AsyncResult<FollowStateDto> {
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const parsed = parseInput(FollowInputSchema, input);
    if (!parsed.ok) return parsed;
    const organizationId = parsed.value.organizationId as OrganizationId;
    const created = await this.deps.follows.follow(user.value, organizationId, ctx.clock.now());
    if (!created.ok) return created;
    if (created.value) {
      await this.deps.publisher.publish(
        stampEvents(
          [pendingEvent('BusinessFollowed', { organizationId, userId: user.value })],
          ctx,
          this.deps.ids,
          organizationId,
        ),
      );
    }
    return ok({ organizationId, following: true, changed: created.value });
  }
}
