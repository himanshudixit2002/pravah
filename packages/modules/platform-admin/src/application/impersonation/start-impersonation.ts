import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { validateImpersonationRequest } from '../../domain/impersonation';
import {
  StartImpersonationInputSchema,
  type StartImpersonationInput,
  type StartedImpersonationDto,
} from '../../contracts/impersonation';
import { requireAdmin } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { toGrantDto } from '../dto';
import { parseInput } from '../validate';

/**
 * Starts "view as" for support: only with the consent reference the user gave, time-boxed to 30
 * minutes, on an active member of an active business. The audit module opens the session and
 * records `platform.impersonation.started`; the raw token comes back once and is stored only as
 * its SHA-256.
 */
export class StartImpersonationUseCase {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'impersonation'>) {}

  async execute(
    input: StartImpersonationInput,
    ctx: ActorContext,
  ): AsyncResult<StartedImpersonationDto> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(StartImpersonationInputSchema, input);
    if (!parsed.ok) return parsed;
    const command = validateImpersonationRequest(
      {
        organizationId: asId<'OrganizationId'>(parsed.value.organizationId),
        targetUserId: asId<'UserId'>(parsed.value.targetUserId),
        consentReference: parsed.value.consentReference,
        reason: parsed.value.reason,
        ip: parsed.value.ip ?? null,
        device: parsed.value.device ?? null,
      },
      admin.value,
    );
    if (!command.ok) return command;
    const issued = await this.deps.impersonation.start(command.value, ctx);
    if (!issued.ok) return issued;
    return ok({ token: issued.value.token, grant: toGrantDto(issued.value.grant) });
  }
}
