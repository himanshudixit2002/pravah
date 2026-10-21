import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type AuthSessionDto } from '../../contracts/auth';
import { toAuthSessionDto } from '../../contracts/mappers';
import { type AuthGateway } from '../../domain/ports';

/** The provider's current session for this client, or null when signed out. */
export class GetCurrentSessionQuery {
  constructor(private readonly auth: AuthGateway) {}

  async execute(
    _input: Record<string, never>,
    _ctx: ActorContext,
  ): AsyncResult<AuthSessionDto | null> {
    const session = await this.auth.getSession();
    if (!session.ok) return session;
    return ok(session.value === null ? null : toAuthSessionDto(session.value));
  }
}
