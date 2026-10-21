import {
  asId,
  type ActorContext,
  type AsyncResult,
  type OrganizationId,
  type Page,
} from '@pravah/kernel';
import {
  ListImpersonationSessionsInputSchema,
  type ListImpersonationSessionsInput,
} from '../contracts/impersonation';
import { type ImpersonationSession } from '../domain/impersonation';
import { type ImpersonationFilter, type ImpersonationSessions } from '../domain/ports';
import { requireAuditView, toPageRequest, toUserId } from './filters';
import { parseInput } from './validation';

/**
 * Admin console: every session, filterable. Organization owners: the sessions that targeted their
 * organization, so impersonation is never invisible to the business it touched.
 */
export class ListImpersonationSessionsQuery {
  constructor(private readonly sessions: ImpersonationSessions) {}

  async execute(
    input: ListImpersonationSessionsInput,
    ctx: ActorContext,
  ): AsyncResult<Page<ImpersonationSession>> {
    const parsed = parseInput(ListImpersonationSessionsInputSchema, input);
    if (!parsed.ok) return parsed;
    let organizationId: OrganizationId | undefined =
      parsed.value.organizationId === undefined
        ? undefined
        : asId<'OrganizationId'>(parsed.value.organizationId);
    if (!ctx.isPlatformAdmin) {
      const organization = requireAuditView(ctx);
      if (!organization.ok) return organization;
      organizationId = organization.value;
    }
    const filter: ImpersonationFilter = {
      organizationId,
      adminUserId:
        parsed.value.adminUserId === undefined ? undefined : toUserId(parsed.value.adminUserId),
      targetUserId:
        parsed.value.targetUserId === undefined ? undefined : toUserId(parsed.value.targetUserId),
      activeOnly: parsed.value.activeOnly,
    };
    return this.sessions.list(filter, toPageRequest(parsed.value));
  }
}
