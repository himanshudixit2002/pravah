import { asId, ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type MarkReadInput, type MarkReadOutput } from '../../contracts/notifications';
import { type NotificationRepository } from '../../domain/ports';

export interface MarkReadDeps {
  readonly notifications: NotificationRepository;
}

/** Marks the given notifications read. Ids belonging to someone else are ignored, never an error. */
export class MarkReadUseCase {
  constructor(private readonly deps: MarkReadDeps) {}

  async execute(input: MarkReadInput, ctx: ActorContext): AsyncResult<MarkReadOutput> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const ids = [...new Set(input.ids)].map((id) => asId<'NotificationId'>(id));
    const updated = await this.deps.notifications.markRead(actor.value, ids, ctx.clock.now());
    if (!updated.ok) return updated;
    return ok({ updated: updated.value });
  }
}

/** Clears the badge in one go. */
export class MarkAllReadUseCase {
  constructor(private readonly deps: MarkReadDeps) {}

  async execute(_input: Record<string, never>, ctx: ActorContext): AsyncResult<MarkReadOutput> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const updated = await this.deps.notifications.markAllRead(actor.value, ctx.clock.now());
    if (!updated.ok) return updated;
    return ok({ updated: updated.value });
  }
}
