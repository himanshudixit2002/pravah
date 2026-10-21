import {
  asId,
  requireActor,
  requirePlatformAdmin,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import {
  StartImpersonationSessionInputSchema,
  type StartImpersonationSessionInput,
} from '../contracts/impersonation';
import { prepareImpersonationSession, type ImpersonationSession } from '../domain/impersonation';
import { type ImpersonationSessions } from '../domain/ports';
import { parseInput } from './validation';

/**
 * "View as" for support: a platform admin opens a time-boxed session on one member of one
 * organization, citing the consent the member gave (ticket, email, call reference).
 */
export class StartImpersonationSessionUseCase {
  constructor(private readonly sessions: ImpersonationSessions) {}

  async execute(
    input: StartImpersonationSessionInput,
    ctx: ActorContext,
  ): AsyncResult<ImpersonationSession> {
    const admin = requirePlatformAdmin(ctx);
    if (!admin.ok) return admin;
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = parseInput(StartImpersonationSessionInputSchema, input);
    if (!parsed.ok) return parsed;
    const prepared = prepareImpersonationSession(
      {
        adminUserId: actor.value,
        organizationId: asId<'OrganizationId'>(parsed.value.organizationId),
        targetUserId: asId<'UserId'>(parsed.value.targetUserId),
        consentReference: parsed.value.consentReference,
        reason: parsed.value.reason,
        maxMinutes: parsed.value.maxMinutes,
        ip: parsed.value.ip,
        device: parsed.value.device,
      },
      ctx.clock.now(),
    );
    if (!prepared.ok) return prepared;
    return this.sessions.start(prepared.value, ctx);
  }
}
