import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  SignUpWithPasswordInputSchema,
  type SignUpOutcomeDto,
  type SignUpWithPasswordInput,
} from '../../contracts/auth';
import { toAuthSessionDto, toAuthUserDto } from '../../contracts/mappers';
import { validateInput } from '../../contracts/validate';
import { type AuthGateway } from '../../domain/ports';

/**
 * Email/phone + password sign-up. With email confirmation on, the session is null until the user
 * clicks the link; the apps then call `RegisterUser` on the first real session.
 */
export class SignUpWithPasswordUseCase {
  constructor(private readonly auth: AuthGateway) {}

  async execute(input: SignUpWithPasswordInput, ctx: ActorContext): AsyncResult<SignUpOutcomeDto> {
    const parsed = validateInput(SignUpWithPasswordInputSchema, input);
    if (!parsed.ok) return parsed;
    const outcome = await this.auth.signUpWithPassword({
      credentials: parsed.value.credentials,
      displayName: parsed.value.displayName,
      emailRedirectTo: parsed.value.emailRedirectTo,
      captchaToken: parsed.value.captchaToken,
    });
    if (!outcome.ok) return outcome;
    ctx.logger.info('sign-up completed', {
      userId: outcome.value.user.id,
      confirmationRequired: outcome.value.session === null,
    });
    return ok({
      user: toAuthUserDto(outcome.value.user),
      session: outcome.value.session === null ? null : toAuthSessionDto(outcome.value.session),
      confirmationRequired: outcome.value.session === null,
    });
  }
}
