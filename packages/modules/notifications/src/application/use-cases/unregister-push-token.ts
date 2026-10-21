import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type UnregisterPushTokenInput } from '../../contracts/notifications';
import { type PushTokenRepository } from '../../domain/ports';

export interface UnregisterPushTokenDeps {
  readonly pushTokens: PushTokenRepository;
}

/** On logout: the device must stop receiving this user's pushes even though the token itself stays valid. */
export class UnregisterPushTokenUseCase {
  constructor(private readonly deps: UnregisterPushTokenDeps) {}

  async execute(
    input: UnregisterPushTokenInput,
    ctx: ActorContext,
  ): AsyncResult<{ removed: boolean }> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const removed = await this.deps.pushTokens.unregister(
      actor.value,
      input.token.trim(),
      ctx.clock.now(),
    );
    if (!removed.ok) return removed;
    return ok({ removed: removed.value });
  }
}
