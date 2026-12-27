import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { Campaign } from '../../domain/campaign/campaign';
import { findTemplate } from '../../domain/campaign/templates';
import { PERMISSIONS } from '../../domain/types';
import { CreateCampaignInputSchema, type CampaignDto, type CreateCampaignInput } from '../../contracts/campaigns';
import { metaOf, requireMember } from '../access';
import { type RewardsDeps } from '../deps';
import { toCampaignDto } from '../dto';
import { parseInput } from '../validate';
import { baseSettings, toSettings } from './campaign-input';
import { ensureRuleFeatures } from './support';

/**
 * Creates a draft campaign, blank or from one of the ten templates (the template's rules and defaults
 * fill whatever the builder left out). The plan must include every feature the rules use; the
 * `active_campaigns` limit is checked later, on publish.
 */
export class CreateCampaignUseCase {
  constructor(
    private readonly deps: Pick<RewardsDeps, 'campaigns' | 'entitlements' | 'registries' | 'ids' | 'config'>,
  ) {}

  async execute(input: CreateCampaignInput, ctx: ActorContext): AsyncResult<CampaignDto> {
    const orgId = requireMember(ctx, PERMISSIONS.campaignManage);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CreateCampaignInputSchema, input);
    if (!parsed.ok) return parsed;
    const template = parsed.value.templateKey ? findTemplate(parsed.value.templateKey) : null;
    const now = ctx.clock.now();
    const settings = toSettings(
      parsed.value.settings,
      baseSettings(template, now),
      this.deps.config.currency,
      this.deps.registries,
    );
    if (!settings.ok) return settings;
    const features = await ensureRuleFeatures(this.deps.entitlements, orgId.value, settings.value.rules, this.deps.registries);
    if (!features.ok) return features;
    const campaign = Campaign.create(
      {
        id: this.deps.ids.next<'CampaignId'>(),
        organizationId: orgId.value,
        currency: this.deps.config.currency,
        settings: settings.value,
        now,
        actorId: ctx.actorId,
      },
      this.deps.registries,
    );
    if (!campaign.ok) return campaign;
    const saved = await this.deps.campaigns.insert(campaign.value, metaOf(ctx));
    if (!saved.ok) return saved;
    ctx.logger.info('rewards.campaign_created', { campaignId: saved.value.id, template: template?.key ?? null });
    return ok(toCampaignDto(saved.value));
  }
}
