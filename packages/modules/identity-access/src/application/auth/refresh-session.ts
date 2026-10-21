import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  RefreshSessionInputSchema,
  type AuthSessionDto,
  type RefreshSessionInput,
} from '../../contracts/auth';
import { toAuthSessionDto } from '../../contracts/mappers';
import { validateInput } from '../../contracts/validate';
import { type AuthGateway } from '../../domain/ports';

/** Rotates the refresh token. Mobile passes the stored token explicitly; web relies on the cookie session. */
export class RefreshSessionUseCase {
  constructor(private readonly auth: AuthGateway) {}

  async execute(input: RefreshSessionInput, _ctx: ActorContext): AsyncResult<AuthSessionDto> {
    const parsed = validateInput(RefreshSessionInputSchema, input);
    if (!parsed.ok) return parsed;
    const session = await this.auth.refreshSession(parsed.value.refreshToken);
    if (!session.ok) return session;
    return ok(toAuthSessionDto(session.value));
  }
}
