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

/** Reverses a scheduled deletion while the grace period is running. */
export class CancelAccountDeletionUseCase {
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
    const cancelled = found.value.cancelDeletion(ctx.clock.now(), parsed.value.source);
    if (!cancelled.ok) return cancelled;
    const saved = await this.profiles.cancelDeletion(cancelled.value);
    if (!saved.ok) return saved;
    ctx.logger.info('account deletion cancelled', { userId: actor.value });
    return ok({ profile: toProfileDto(saved.value), scheduledFor: null });
  }
}
