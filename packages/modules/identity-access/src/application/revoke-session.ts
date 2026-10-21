import { asId, err, ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { toSessionDto } from '../contracts/mappers';
import {
  RevokeSessionInputSchema,
  type RevokeSessionInput,
  type SessionDto,
} from '../contracts/sessions';
import { validateInput } from '../contracts/validate';
import { IdentityErrors } from '../domain/errors';
import { type SessionRegistry } from '../domain/ports';
import { type SessionId } from '../domain/types';

/**
 * Marks one of the caller's devices as revoked. The apps' session refresh consults the registry and
 * signs that device out on its next refresh; a session another user owns is reported as not found
 * so ids cannot be probed.
 */
export class RevokeSessionUseCase {
  constructor(private readonly sessions: SessionRegistry) {}

  async execute(input: RevokeSessionInput, ctx: ActorContext): AsyncResult<SessionDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = validateInput(RevokeSessionInputSchema, input);
    if (!parsed.ok) return parsed;
    const sessionId = asId<'SessionId'>(parsed.value.sessionId) as SessionId;
    const found = await this.sessions.findById(sessionId, actor.value);
    if (!found.ok) return found;
    if (found.value === null) return err(IdentityErrors.SessionNotFound({ sessionId }));
    const revoked = found.value.revoke(ctx.clock.now());
    if (!revoked.ok) return revoked;
    const saved = await this.sessions.revoke(sessionId, actor.value);
    if (!saved.ok) return saved;
    ctx.logger.info('session revoked', { userId: actor.value, sessionId });
    return ok(toSessionDto(saved.value));
  }
}
