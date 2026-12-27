import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type OrderSettingsDto } from '../../contracts/settings';
import { requireMember } from '../access';
import { PERMISSIONS, type OrdersFulfillmentDeps } from '../deps';
import { toSettingsDto } from '../dto';

/** The organization's order settings (defaults with version 0 before the first save). */
export class GetOrderSettingsQuery {
  constructor(private readonly deps: Pick<OrdersFulfillmentDeps, 'settings'>) {}

  async execute(ctx: ActorContext): AsyncResult<OrderSettingsDto> {
    const orgId = requireMember(ctx, PERMISSIONS.view);
    if (!orgId.ok) return orgId;
    const settings = await this.deps.settings.get(orgId.value);
    return settings.ok ? ok(toSettingsDto(settings.value)) : settings;
  }
}
