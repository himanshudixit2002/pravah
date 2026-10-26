import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type GlobalSettingsDto } from '../../contracts/settings';
import { requireAdmin } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { toGlobalSettingsDto } from './assemble-settings';

/** Every global setting with its version, for the settings form. */
export class GetGlobalSettingsQuery {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'settings'>) {}

  async execute(_input: Record<string, never>, ctx: ActorContext): AsyncResult<GlobalSettingsDto> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const rows = await this.deps.settings.list();
    if (!rows.ok) return rows;
    return ok(toGlobalSettingsDto(rows.value, ctx.logger));
  }
}
