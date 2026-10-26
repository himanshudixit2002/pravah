import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ValidateImpersonationTokenInputSchema,
  type ImpersonationGrantDto,
  type ValidateImpersonationTokenInput,
} from '../../contracts/impersonation';
import { requireAdminOrService } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { toGrantDto } from '../dto';
import { parseInput } from '../validate';

/**
 * What the web app's `buildActorContext` calls on every request that carries a "view as" token:
 * with the service role, or with the session of the admin who started it. A token is valid while
 * not ended, not expired, its admin still a platform admin and its target still an active member
 * of an active business. Feed the grant to `buildImpersonatedActorContext`.
 */
export class ValidateImpersonationTokenUseCase {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'impersonation'>) {}

  async execute(
    input: ValidateImpersonationTokenInput,
    ctx: ActorContext,
  ): AsyncResult<ImpersonationGrantDto> {
    const allowed = requireAdminOrService(ctx);
    if (!allowed.ok) return allowed;
    const parsed = parseInput(ValidateImpersonationTokenInputSchema, input);
    if (!parsed.ok) return parsed;
    const grant = await this.deps.impersonation.validate(parsed.value.token, ctx);
    if (!grant.ok) return grant;
    return ok(toGrantDto(grant.value));
  }
}
