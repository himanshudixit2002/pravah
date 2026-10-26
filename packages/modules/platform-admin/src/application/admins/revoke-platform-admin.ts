import { asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { PlatformAdminErrors } from '../../domain/errors';
import {
  RevokePlatformAdminInputSchema,
  type RevokePlatformAdminInput,
} from '../../contracts/platform-admins';
import { requireAdmin, writeMeta } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { parseInput } from '../validate';

/**
 * Removes a platform admin. Nobody revokes themself (another admin must), and the last admin
 * cannot be removed; the SQL function re-checks both under a lock and ends the revoked admin's
 * open "view as" sessions.
 */
export class RevokePlatformAdminUseCase {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'admins'>) {}

  async execute(
    input: RevokePlatformAdminInput,
    ctx: ActorContext,
  ): AsyncResult<{ readonly userId: string }> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(RevokePlatformAdminInputSchema, input);
    if (!parsed.ok) return parsed;
    const userId = asId<'UserId'>(parsed.value.userId);
    if (userId === admin.value) return err(PlatformAdminErrors.CannotRevokeSelf());
    const revoked = await this.deps.admins.revoke(
      userId,
      parsed.value.reason,
      writeMeta(ctx, admin.value),
    );
    if (!revoked.ok) return revoked;
    return ok({ userId });
  }
}
