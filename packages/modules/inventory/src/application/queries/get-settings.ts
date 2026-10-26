import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type InventorySettingsDto } from '../../contracts/dtos';
import { PERMISSIONS, requireAny } from '../access';
import { type InventoryDeps } from '../deps';
import { toSettingsDto } from '../dto';

/** The organization's valuation method and negative-stock policy (defaults until saved). */
export class GetInventorySettingsQuery {
  constructor(private readonly deps: Pick<InventoryDeps, 'settings'>) {}

  async execute(
    _input: Record<string, never>,
    ctx: ActorContext,
  ): AsyncResult<InventorySettingsDto> {
    const orgId = requireAny(ctx, [PERMISSIONS.view, PERMISSIONS.settings]);
    if (!orgId.ok) return orgId;
    const settings = await this.deps.settings.get(orgId.value);
    return settings.ok ? ok(toSettingsDto(settings.value)) : settings;
  }
}
