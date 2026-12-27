import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type Campaign } from '../../domain/campaign/campaign';
import { type CampaignEndReason, type CampaignEvent, PERMISSIONS } from '../../domain/types';
import {
  CampaignTransitionInputSchema,
  type CampaignDto,
  type CampaignTransitionInput,
} from '../../contracts/campaigns';
import { checkVersion, metaOf, requireMember } from '../access';
import { type RewardsDeps } from '../deps';
import { toCampaignDto } from '../dto';
import { parseInput } from '../validate';
import { ensureCampaignSlot, ensureRuleFeatures, loadCampaign } from './support';

export type TransitionDeps = Pick<RewardsDeps, 'campaigns' | 'entitlements' | 'registries'>;

/**
 * Shared body of Activate/Pause/Resume/End/Archive (`campaign.publish`): version check, plan features
 * and the `active_campaigns` slot for events that start the campaign, the status machine, then the
 * repository's atomic transition (which appends `CampaignActivated` / `CampaignPaused` /
 * `CampaignEnded`).
 */
export async function transitionCampaign(
  deps: TransitionDeps,
  input: CampaignTransitionInput,
  ctx: ActorContext,
  eventFor: (campaign: Campaign, now: Date) => CampaignEvent,
  reason: CampaignEndReason = 'manual',
): AsyncResult<CampaignDto> {
  const orgId = requireMember(ctx, PERMISSIONS.campaignPublish);
  if (!orgId.ok) return orgId;
  const parsed = parseInput(CampaignTransitionInputSchema, input);
  if (!parsed.ok) return parsed;
  const campaign = await loadCampaign(deps.campaigns, orgId.value, parsed.value.campaignId);
  if (!campaign.ok) return campaign;
  const version = checkVersion(campaign.value.snapshot().version, parsed.value.expectedVersion, 'campaign');
  if (!version.ok) return version;
  const now = ctx.clock.now();
  const event = eventFor(campaign.value, now);
  if (event === 'schedule' || event === 'activate' || event === 'resume') {
    const features = await ensureRuleFeatures(deps.entitlements, orgId.value, campaign.value.rules, deps.registries);
    if (!features.ok) return features;
    const slot = await ensureCampaignSlot(deps, campaign.value, event);
    if (!slot.ok) return slot;
  }
  const transition = campaign.value.transition(event, now, ctx.actorId, reason);
  if (!transition.ok) return transition;
  const saved = await deps.campaigns.transition(campaign.value, transition.value, parsed.value.expectedVersion, metaOf(ctx));
  if (!saved.ok) return saved;
  ctx.logger.info('rewards.campaign_transition', { campaignId: saved.value.id, event, to: transition.value.to });
  return ok(toCampaignDto(saved.value));
}
