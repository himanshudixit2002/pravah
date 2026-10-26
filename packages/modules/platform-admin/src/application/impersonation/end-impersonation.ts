import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  EndImpersonationInputSchema,
  type EndImpersonationInput,
  type ImpersonationGrantDto,
} from '../../contracts/impersonation';
import { requireAdmin } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { toGrantDto } from '../dto';
import { parseInput } from '../validate';

/**
 * Ends a "view as" session early (the banner's "end" button passes the token; the console passes
 * the session id). The audit module records `platform.impersonation.ended`; the token stops
 * validating immediately.
 */
export class EndImpersonationUseCase {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'impersonation'>) {}

  async execute(
    input: EndImpersonationInput,
    ctx: ActorContext,
  ): AsyncResult<ImpersonationGrantDto> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(EndImpersonationInputSchema, input);
    if (!parsed.ok) return parsed;
    const ended = await this.deps.impersonation.end(parsed.value, ctx);
    if (!ended.ok) return ended;
    return ok(toGrantDto(ended.value));
  }
}
