import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  VerifyTotpInputSchema,
  type AuthSessionDto,
  type VerifyTotpInput,
} from '../../contracts/auth';
import { toAuthSessionDto } from '../../contracts/mappers';
import { validateInput } from '../../contracts/validate';
import { type AuthGateway } from '../../domain/ports';

/** Confirms an enrolment or answers a challenge; the returned session is at assurance level 2. */
export class VerifyTotpUseCase {
  constructor(private readonly auth: AuthGateway) {}

  async execute(input: VerifyTotpInput, ctx: ActorContext): AsyncResult<AuthSessionDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = validateInput(VerifyTotpInputSchema, input);
    if (!parsed.ok) return parsed;
    const session = await this.auth.verifyTotp(parsed.value);
    if (!session.ok) {
      ctx.logger.warn('totp verification failed', {
        userId: actor.value,
        code: session.error.code,
      });
      return session;
    }
    return ok(toAuthSessionDto(session.value));
  }
}
