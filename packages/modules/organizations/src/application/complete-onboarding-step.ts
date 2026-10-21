import {
  err,
  ok,
  requireOrganization,
  requirePermission,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { OrganizationErrors } from '../domain/errors';
import { isOnboardingStepKey } from '../domain/onboarding';
import { type CompleteOnboardingStepOutput } from '../contracts/dtos';
import {
  CompleteOnboardingStepInputSchema,
  type CompleteOnboardingStepInput,
} from '../contracts/inputs';
import { PERMISSIONS } from './access';
import { type OrganizationsDeps } from './deps';
import { toChecklistDto } from './dto';
import { parseInput } from './validate';

/**
 * Marks a wizard step done. Completing the last required step activates the organization
 * (`onboarding -> active`) in the same transaction. Which steps are required is the adapter's
 * knowledge (domain constant in memory, SQL constant in Postgres), never an input.
 */
export class CompleteOnboardingStepUseCase {
  constructor(private readonly deps: Pick<OrganizationsDeps, 'onboarding'>) {}

  async execute(
    input: CompleteOnboardingStepInput,
    ctx: ActorContext,
  ): AsyncResult<CompleteOnboardingStepOutput> {
    const allowed = requirePermission(ctx, PERMISSIONS.manage);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CompleteOnboardingStepInputSchema, input);
    if (!parsed.ok) return parsed;
    if (!isOnboardingStepKey(parsed.value.stepKey)) {
      return err(OrganizationErrors.OnboardingStepUnknown({ step: parsed.value.stepKey }));
    }
    const result = await this.deps.onboarding.completeStep(
      orgId.value,
      parsed.value.stepKey,
      parsed.value.data,
      ctx.clock.now(),
    );
    if (!result.ok) return result;
    return ok({
      checklist: toChecklistDto(result.value.checklist),
      activated: result.value.activated,
    });
  }
}
