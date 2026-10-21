import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  VerifyOtpInputSchema,
  type AuthSessionDto,
  type VerifyOtpInput,
} from '../../contracts/auth';
import { toAuthSessionDto } from '../../contracts/mappers';
import { validateInput } from '../../contracts/validate';
import { type AuthGateway } from '../../domain/ports';

/** Completes a phone OTP, email OTP or magic-link flow and returns the new session. */
export class VerifyOtpUseCase {
  constructor(private readonly auth: AuthGateway) {}

  async execute(input: VerifyOtpInput, ctx: ActorContext): AsyncResult<AuthSessionDto> {
    const parsed = validateInput(VerifyOtpInputSchema, input);
    if (!parsed.ok) return parsed;
    const session = await this.auth.verifyOtp(parsed.value);
    if (!session.ok) {
      ctx.logger.warn('otp verification failed', {
        type: parsed.value.type,
        code: session.error.code,
      });
      return session;
    }
    return ok(toAuthSessionDto(session.value));
  }
}
