import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { toSessionDto } from '../contracts/mappers';
import {
  RecordLoginInputSchema,
  type RecordLoginInput,
  type RecordLoginOutput,
} from '../contracts/sessions';
import { validateInput } from '../contracts/validate';
import { type SessionRegistry } from '../domain/ports';

/**
 * Called by the apps after every sign-in and session refresh. Upserts the device row and lets the
 * registry decide whether this is a new device (which appends `NewLoginDetected` for notifications).
 */
export class RecordLoginUseCase {
  constructor(private readonly sessions: SessionRegistry) {}

  async execute(input: RecordLoginInput, ctx: ActorContext): AsyncResult<RecordLoginOutput> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = validateInput(RecordLoginInputSchema, input);
    if (!parsed.ok) return parsed;
    const outcome = await this.sessions.recordLogin({ userId: actor.value, ...parsed.value });
    if (!outcome.ok) return outcome;
    if (outcome.value.isNewDevice) {
      ctx.logger.info('new device login', {
        userId: actor.value,
        sessionId: outcome.value.session.id,
        platform: parsed.value.platform,
      });
    }
    return ok({
      session: toSessionDto(outcome.value.session, parsed.value.supabaseSessionId),
      isNewDevice: outcome.value.isNewDevice,
    });
  }
}
