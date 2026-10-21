import { requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { UnenrollFactorInputSchema, type UnenrollFactorInput } from '../../contracts/auth';
import { validateInput } from '../../contracts/validate';
import { type AuthGateway } from '../../domain/ports';

/** Removes a second factor. The provider requires an AAL2 session for this, so the UI re-verifies first. */
export class UnenrollMfaFactorUseCase {
  constructor(private readonly auth: AuthGateway) {}

  async execute(input: UnenrollFactorInput, ctx: ActorContext): AsyncResult<void> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = validateInput(UnenrollFactorInputSchema, input);
    if (!parsed.ok) return parsed;
    const removed = await this.auth.unenrollFactor(parsed.value.factorId);
    if (removed.ok) ctx.logger.info('mfa factor removed', { userId: actor.value });
    return removed;
  }
}
