import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type PlatformAdminDto } from '../../contracts/platform-admins';
import { requireAdmin } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { toPlatformAdminDto } from '../dto';

/** Every platform admin with who granted the access and when. */
export class ListPlatformAdminsQuery {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'admins'>) {}

  async execute(
    _input: Record<string, never>,
    ctx: ActorContext,
  ): AsyncResult<readonly PlatformAdminDto[]> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const admins = await this.deps.admins.list();
    if (!admins.ok) return admins;
    return ok(admins.value.map(toPlatformAdminDto));
  }
}
