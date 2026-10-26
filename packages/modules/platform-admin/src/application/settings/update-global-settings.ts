import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { definitionOfField } from '../../domain/settings';
import {
  UpdateGlobalSettingsInputSchema,
  type GlobalSettingsDto,
  type UpdateGlobalSettingsInput,
} from '../../contracts/settings';
import { requireAdmin, writeMeta } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { parseInput } from '../validate';
import { toGlobalSettingsDto } from './assemble-settings';

/**
 * Changes one or more settings. Each value is validated with its Zod schema here and again by
 * `app.admin_check_setting` in SQL; each key carries the version the form loaded, so two admins
 * editing different settings never conflict while a stale edit of the same one gets `CONFLICT`.
 */
export class UpdateGlobalSettingsUseCase {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'settings'>) {}

  async execute(
    input: UpdateGlobalSettingsInput,
    ctx: ActorContext,
  ): AsyncResult<GlobalSettingsDto> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(UpdateGlobalSettingsInputSchema, input);
    if (!parsed.ok) return parsed;
    const changes = parsed.value.changes.map((change) => ({
      key: definitionOfField(change.field).key,
      value: change.value,
      expectedVersion: change.expectedVersion,
    }));
    const updated = await this.deps.settings.update(changes, writeMeta(ctx, admin.value));
    if (!updated.ok) return updated;
    const rows = await this.deps.settings.list();
    if (!rows.ok) return rows;
    return ok(toGlobalSettingsDto(rows.value, ctx.logger));
  }
}
