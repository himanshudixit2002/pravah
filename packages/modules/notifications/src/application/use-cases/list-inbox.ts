import {
  normalizePageRequest,
  ok,
  requireActor,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import {
  toNotificationDto,
  type InboxPageDto,
  type ListInboxInput,
} from '../../contracts/notifications';
import { type InboxQuery, type NotificationRepository } from '../../domain/ports';

export interface ListInboxDeps {
  readonly notifications: NotificationRepository;
}

/** Keyset-paged inbox, newest first. Deferred notifications appear only once they are due. */
export class ListInboxQuery {
  constructor(private readonly deps: ListInboxDeps) {}

  async execute(input: ListInboxInput, ctx: ActorContext): AsyncResult<InboxPageDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const page = normalizePageRequest({ limit: input.limit, cursor: input.cursor });
    const query: InboxQuery = {
      limit: page.limit,
      ...(page.cursor ? { cursor: page.cursor } : {}),
      ...(input.unreadOnly ? { unreadOnly: true } : {}),
    };
    const result = await this.deps.notifications.listInbox(actor.value, query, ctx.clock.now());
    if (!result.ok) return result;
    return ok({
      items: result.value.items.map(toNotificationDto),
      nextCursor: result.value.nextCursor,
    });
  }
}
