import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type UnreadCountDto } from '../../contracts/notifications';
import { type NotificationRepository } from '../../domain/ports';

export interface UnreadCountDeps {
  readonly notifications: NotificationRepository;
}

/** Badge count: unread and already visible (deferred rows do not count until due). */
export class UnreadCountQuery {
  constructor(private readonly deps: UnreadCountDeps) {}

  async execute(_input: Record<string, never>, ctx: ActorContext): AsyncResult<UnreadCountDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const count = await this.deps.notifications.unreadCount(actor.value, ctx.clock.now());
    if (!count.ok) return count;
    return ok({ count: count.value });
  }
}
