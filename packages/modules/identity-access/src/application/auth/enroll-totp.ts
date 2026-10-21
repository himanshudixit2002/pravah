import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  EnrollTotpInputSchema,
  type EnrollTotpInput,
  type TotpEnrollmentDto,
} from '../../contracts/auth';
import { toTotpEnrollmentDto } from '../../contracts/mappers';
import { validateInput } from '../../contracts/validate';
import { type AuthGateway } from '../../domain/ports';

/** Starts TOTP enrolment. The secret and QR code go straight to the screen and are never logged. */
export class EnrollTotpUseCase {
  constructor(private readonly auth: AuthGateway) {}

  async execute(input: EnrollTotpInput, ctx: ActorContext): AsyncResult<TotpEnrollmentDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = validateInput(EnrollTotpInputSchema, input);
    if (!parsed.ok) return parsed;
    const enrollment = await this.auth.enrollTotp(parsed.value.friendlyName);
    if (!enrollment.ok) return enrollment;
    ctx.logger.info('totp enrolment started', { userId: actor.value });
    return ok(toTotpEnrollmentDto(enrollment.value));
  }
}
