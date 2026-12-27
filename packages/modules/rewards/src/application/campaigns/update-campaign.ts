import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { PERMISSIONS } from '../../domain/types';
import { UpdateCampaignInputSchema, type CampaignDto, type UpdateCampaignInput } from '../../contracts/campaigns';
import { checkVersion, metaOf, requireMember } from '../access';
import { type RewardsDeps } from '../deps';
import { toCampaignDto } from '../dto';
import { parseInput } from '../validate';
import { toSettings } from './campaign-input';
import { ensureRuleFeatures, loadCampaign } from './support';

/**
 * Edits a draft or paused campaign (optimistic concurrency on `expectedVersion`). Omitted settings keep
 * their value; a rules change bumps `rulesVersion` so later traces name the rules they ran.
 */
export class UpdateCampaignUseCase {
  constructor(private readonly deps: Pick<RewardsDeps, 'campaigns' | 'entitlements' | 'registries' | 'config'>) {}

  async execute(input: UpdateCampaignInput, ctx: ActorContext): AsyncResult<CampaignDto> {
    const orgId = requireMember(ctx, PERMISSIONS.campaignManage);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(UpdateCampaignInputSchema, input);
    if (!parsed.ok) return parsed;
    const campaign = await loadCampaign(this.deps.campaigns, orgId.value, parsed.value.campaignId);
    if (!campaign.ok) return campaign;
    const current = campaign.value.snapshot();
    const version = checkVersion(current.version, parsed.value.expectedVersion, 'campaign');
    if (!version.ok) return version;
    const settings = toSettings(parsed.value.settings, current, current.currency, this.deps.registries);
    if (!settings.ok) return settings;
    const features = await ensureRuleFeatures(this.deps.entitlements, orgId.value, settings.value.rules, this.deps.registries);
    if (!features.ok) return features;
    const updated = campaign.value.update(settings.value, this.deps.registries, ctx.clock.now(), ctx.actorId);
    if (!updated.ok) return updated;
    const saved = await this.deps.campaigns.update(campaign.value, parsed.value.expectedVersion, metaOf(ctx));
    if (!saved.ok) return saved;
    return ok(toCampaignDto(saved.value));
  }
}
