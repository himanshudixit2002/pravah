import { ok, type ActorContext, type AsyncResult, type UserId } from '@pravah/kernel';
import {
  FinalizeAccountDeletionsInputSchema,
  type FinalizeAccountDeletionsInput,
  type FinalizeAccountDeletionsOutput,
} from '../contracts/profile';
import { validateInput } from '../contracts/validate';
import { type AuthAdminGateway, type UserProfileRepository } from '../domain/ports';
import { requireServiceRole } from './access';

/**
 * Scheduled job (service role): every profile whose grace period has ended is anonymised, its
 * sessions revoked and the auth user soft-deleted. One failure never stops the batch.
 */
export class FinalizeAccountDeletionsUseCase {
  constructor(
    private readonly profiles: UserProfileRepository,
    private readonly authAdmin: AuthAdminGateway,
  ) {}

  async execute(
    input: FinalizeAccountDeletionsInput,
    ctx: ActorContext,
  ): AsyncResult<FinalizeAccountDeletionsOutput> {
    const service = requireServiceRole(ctx);
    if (!service.ok) return service;
    const parsed = validateInput(FinalizeAccountDeletionsInputSchema, input);
    if (!parsed.ok) return parsed;
    const now = ctx.clock.now();
    const due = await this.profiles.listDueForDeletion(now, parsed.value.limit);
    if (!due.ok) return due;

    const finalized: UserId[] = [];
    const failed: { userId: UserId; code: string }[] = [];
    for (const profile of due.value) {
      const anonymised = profile.finalizeDeletion(now);
      if (!anonymised.ok) {
        failed.push({ userId: profile.id, code: anonymised.error.code });
        continue;
      }
      const saved = await this.profiles.finalizeDeletion(anonymised.value);
      if (!saved.ok) {
        failed.push({ userId: profile.id, code: saved.error.code });
        continue;
      }
      const removed = await this.authAdmin.deleteUser(profile.id);
      if (!removed.ok) {
        ctx.logger.error('auth user soft-delete failed after profile finalisation', {
          userId: profile.id,
          code: removed.error.code,
        });
        failed.push({ userId: profile.id, code: removed.error.code });
        continue;
      }
      finalized.push(profile.id);
    }
    ctx.logger.info('account deletions finalised', {
      finalized: finalized.length,
      failed: failed.length,
    });
    return ok({ finalized, failed });
  }
}
