import { ok, requireOrganization, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { EmptyInputSchema, type EmptyInput } from '../../contracts/common';
import { type AccountingSettingsDto } from '../../contracts/settings';
import { requireView } from '../access';
import { type AccountingDeps } from '../deps';
import { toSettingsDto } from '../dto';
import { parseInput } from '../validate';

/** The settings accounting runs on, with the policy version the settings form must send back. */
export class GetAccountingSettingsQuery {
  constructor(private readonly deps: Pick<AccountingDeps, 'settings'>) {}

  async execute(input: EmptyInput, ctx: ActorContext): AsyncResult<AccountingSettingsDto> {
    const allowed = requireView(ctx);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(EmptyInputSchema, input);
    if (!parsed.ok) return parsed;
    const settings = await this.deps.settings.get(orgId.value);
    if (!settings.ok) return settings;
    return ok(toSettingsDto(orgId.value, settings.value));
  }
}
