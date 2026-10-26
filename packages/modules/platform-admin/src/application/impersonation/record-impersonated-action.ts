import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { validateImpersonatedAction } from '../../domain/impersonation';
import {
  RecordImpersonatedActionInputSchema,
  type RecordImpersonatedActionInput,
  type RecordedImpersonatedActionDto,
} from '../../contracts/impersonation';
import { requireAdminOrService } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { parseInput } from '../validate';

/**
 * Audits one action taken while viewing as someone (`platform.impersonation.action` in the target
 * organization's log, actor = the admin). The web app's server-action wrapper calls it for every
 * action of an impersonated request, with the admin's own context; an invalid or expired token is
 * refused, so nothing runs unaudited.
 */
export class RecordImpersonatedActionUseCase {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'impersonation'>) {}

  async execute(
    input: RecordImpersonatedActionInput,
    ctx: ActorContext,
  ): AsyncResult<RecordedImpersonatedActionDto> {
    const allowed = requireAdminOrService(ctx);
    if (!allowed.ok) return allowed;
    const parsed = parseInput(RecordImpersonatedActionInputSchema, input);
    if (!parsed.ok) return parsed;
    const action = validateImpersonatedAction(parsed.value);
    if (!action.ok) return action;
    const recorded = await this.deps.impersonation.recordAction(
      parsed.value.token,
      action.value,
      ctx,
    );
    if (!recorded.ok) return recorded;
    return ok({ auditEntryId: recorded.value.auditEntryId });
  }
}
