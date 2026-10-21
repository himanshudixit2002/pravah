import { err, ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { toProfileDto } from '../contracts/mappers';
import {
  AccountDeletionInputSchema,
  type AccountDeletionInput,
  type AccountDeletionOutput,
} from '../contracts/profile';
import { validateInput } from '../contracts/validate';
import { IdentityErrors } from '../domain/errors';
import { type UserProfileRepository } from '../domain/ports';

/**
 * "Delete my account": soft. The profile enters `deletion_scheduled` with a 30-day grace period
 * during which the user can still sign in and cancel; `FinalizeAccountDeletionsUseCase` does the rest.
 */
export class RequestAccountDeletionUseCase {
  constructor(private readonly profiles: UserProfileRepository) {}

  async execute(
    input: AccountDeletionInput,
    ctx: ActorContext,
  ): AsyncResult<AccountDeletionOutput> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = validateInput(AccountDeletionInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.profiles.findById(actor.value);
    if (!found.ok) return found;
    if (found.value === null) return err(IdentityErrors.ProfileNotFound({ userId: actor.value }));
    const scheduled = found.value.requestDeletion(ctx.clock.now(), parsed.value.source);
    if (!scheduled.ok) return scheduled;
    const saved = await this.profiles.scheduleDeletion(scheduled.value);
    if (!saved.ok) return saved;
    ctx.logger.info('account deletion requested', {
      userId: actor.value,
      scheduledFor: saved.value.deletionScheduledFor?.toISOString() ?? null,
    });
    return ok({
      profile: toProfileDto(saved.value),
      scheduledFor: saved.value.deletionScheduledFor?.toISOString() ?? null,
    });
  }
}
