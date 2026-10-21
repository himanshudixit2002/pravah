import { ok, requireOrganization, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { OrganizationSettings } from '../../domain/settings';
import { type OnboardingChecklistDto } from '../../contracts/dtos';
import { type SettingsDto } from '../../contracts/settings';
import { type OrganizationsDeps } from '../deps';
import { toChecklistDto, toSettingsDto } from '../dto';

/** Settings of the current organization; defaults (version 0) when no row exists yet. */
export class GetSettingsQuery {
  constructor(private readonly deps: Pick<OrganizationsDeps, 'settings'>) {}

  async execute(ctx: ActorContext): AsyncResult<SettingsDto> {
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const found = await this.deps.settings.get(orgId.value);
    if (!found.ok) return found;
    return ok(toSettingsDto(found.value ?? OrganizationSettings.defaults(orgId.value)));
  }
}

export class GetOnboardingChecklistQuery {
  constructor(private readonly deps: Pick<OrganizationsDeps, 'onboarding'>) {}

  async execute(ctx: ActorContext): AsyncResult<OnboardingChecklistDto> {
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const found = await this.deps.onboarding.get(orgId.value);
    return found.ok ? ok(toChecklistDto(found.value)) : found;
  }
}
