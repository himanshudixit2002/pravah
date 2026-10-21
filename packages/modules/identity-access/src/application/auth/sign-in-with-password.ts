import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  SignInWithPasswordInputSchema,
  type AuthSessionDto,
  type SignInWithPasswordInput,
} from '../../contracts/auth';
import { toAuthSessionDto } from '../../contracts/mappers';
import { validateInput } from '../../contracts/validate';
import { type AuthGateway } from '../../domain/ports';

/** Password sign-in. Wrong credentials and unknown accounts both map to `IDENTITY_INVALID_CREDENTIALS`. */
export class SignInWithPasswordUseCase {
  constructor(private readonly auth: AuthGateway) {}

  async execute(input: SignInWithPasswordInput, ctx: ActorContext): AsyncResult<AuthSessionDto> {
    const parsed = validateInput(SignInWithPasswordInputSchema, input);
    if (!parsed.ok) return parsed;
    const session = await this.auth.signInWithPassword(parsed.value.credentials);
    if (!session.ok) {
      ctx.logger.warn('password sign-in failed', { code: session.error.code });
      return session;
    }
    return ok(toAuthSessionDto(session.value));
  }
}
