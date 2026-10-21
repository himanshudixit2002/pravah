import { asId, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { IsPlatformAdminInputSchema, type IsPlatformAdminInput } from '../contracts/profile';
import { validateInput } from '../contracts/validate';
import { type PlatformAdminLookup } from '../domain/ports';
import { requireSelfOrPlatformAdmin } from './access';

/**
 * Platform-admin flag lookup used by composition roots (before `buildActorContext`) and the admin
 * console. A user may ask about themselves; only an admin may ask about someone else.
 */
export class IsPlatformAdminQuery {
  constructor(private readonly platformAdmins: PlatformAdminLookup) {}

  async execute(input: IsPlatformAdminInput, ctx: ActorContext): AsyncResult<boolean> {
    const parsed = validateInput(IsPlatformAdminInputSchema, input);
    if (!parsed.ok) return parsed;
    const target = requireSelfOrPlatformAdmin(
      ctx,
      parsed.value.userId === undefined ? undefined : asId<'UserId'>(parsed.value.userId),
    );
    if (!target.ok) return target;
    return this.platformAdmins.isPlatformAdmin(target.value);
  }
}
