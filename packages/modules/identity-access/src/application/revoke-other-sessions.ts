import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  RevokeOtherSessionsInputSchema,
  type RevokeOtherSessionsInput,
  type RevokeOtherSessionsOutput,
} from '../contracts/sessions';
import { validateInput } from '../contracts/validate';
import { type AuthGateway, type SessionRegistry } from '../domain/ports';

/**
 * "Sign out everywhere else": revokes the other refresh tokens at the provider first (the part that
 * actually locks devices out), then marks the registry rows so the list reflects it immediately.
 */
export class RevokeOtherSessionsUseCase {
  constructor(
    private readonly auth: AuthGateway,
    private readonly sessions: SessionRegistry,
  ) {}

  async execute(
    input: RevokeOtherSessionsInput,
    ctx: ActorContext,
  ): AsyncResult<RevokeOtherSessionsOutput> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = validateInput(RevokeOtherSessionsInputSchema, input);
    if (!parsed.ok) return parsed;
    const signedOut = await this.auth.signOut('others');
    if (!signedOut.ok) return signedOut;
    const revoked = await this.sessions.revokeOthers(
      actor.value,
      parsed.value.currentSupabaseSessionId,
    );
    if (!revoked.ok) return revoked;
    ctx.logger.info('other sessions revoked', { userId: actor.value, count: revoked.value });
    return ok({ revokedCount: revoked.value });
  }
}
