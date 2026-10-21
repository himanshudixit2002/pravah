import { CommonErrors, asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  GetImpersonationSessionInputSchema,
  type GetImpersonationSessionInput,
} from '../contracts/impersonation';
import { type ImpersonationSession, type ImpersonationSessionId } from '../domain/impersonation';
import { type ImpersonationFilter, type ImpersonationSessions } from '../domain/ports';
import { requireAuditView } from './filters';
import { parseInput } from './validation';

/** Platform admins read any session; organization members with `audit.view` read sessions that targeted their organization. */
export class GetImpersonationSessionQuery {
  constructor(private readonly sessions: ImpersonationSessions) {}

  async execute(
    input: GetImpersonationSessionInput,
    ctx: ActorContext,
  ): AsyncResult<ImpersonationSession> {
    const parsed = parseInput(GetImpersonationSessionInputSchema, input);
    if (!parsed.ok) return parsed;
    let filter: ImpersonationFilter = {};
    if (!ctx.isPlatformAdmin) {
      const organization = requireAuditView(ctx);
      if (!organization.ok) return organization;
      filter = { organizationId: organization.value };
    }
    const id: ImpersonationSessionId = asId<'ImpersonationSessionId'>(parsed.value.sessionId);
    const found = await this.sessions.findById(id, filter);
    if (!found.ok) return found;
    return found.value === null
      ? err(CommonErrors.NotFound({ sessionId: parsed.value.sessionId }))
      : ok(found.value);
  }
}
