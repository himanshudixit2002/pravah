import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  GrantPlatformAdminInputSchema,
  type GrantPlatformAdminInput,
  type PlatformAdminDto,
} from '../../contracts/platform-admins';
import { requireAdmin, writeMeta } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { toPlatformAdminDto } from '../dto';
import { parseInput } from '../validate';

/** Makes an existing user a platform admin; audited as a platform-level entry. */
export class GrantPlatformAdminUseCase {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'admins'>) {}

  async execute(input: GrantPlatformAdminInput, ctx: ActorContext): AsyncResult<PlatformAdminDto> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(GrantPlatformAdminInputSchema, input);
    if (!parsed.ok) return parsed;
    const granted = await this.deps.admins.grant(
      asId<'UserId'>(parsed.value.userId),
      parsed.value.reason,
      writeMeta(ctx, admin.value),
    );
    if (!granted.ok) return granted;
    return ok(toPlatformAdminDto(granted.value));
  }
}
