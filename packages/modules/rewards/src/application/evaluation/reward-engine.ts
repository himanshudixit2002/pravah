import { err, ok, type AsyncResult, type CustomerId, type FeatureKey, type OrganizationId } from '@pravah/kernel';
import { type AwardItem } from '../../domain/campaign/award';
import { isCapError } from '../../domain/campaign/caps';
import { evaluateCampaign, type CampaignEvaluation } from '../../domain/campaign/evaluate-campaign';
import { orderCandidates, stackingVerdict, type StackingCandidate } from '../../domain/campaign/stacking';
import { type WriteMeta } from '../../domain/ports';
import { describe as describeText, type Description, type Facts } from '../../domain/rules/types';
import { requiredFeatures } from '../../domain/rules/validate';
import { type CampaignId, type RewardGrantId } from '../../domain/types';
import { type RewardsDeps } from '../deps';
import { buildAward, type AwardSource } from './award-builder';

export type EngineDeps = Pick<
  RewardsDeps,
  'campaigns' | 'awards' | 'entitlements' | 'registries' | 'ids' | 'codes' | 'qrSigner' | 'config' | 'logger'
>;

export interface EngineRequest {
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  readonly facts: Facts;
  readonly source: AwardSource;
  /** Restrict to one campaign (a claim naming its campaign); null evaluates every active campaign. */
  readonly campaignId: CampaignId | null;
  readonly now: Date;
  readonly meta: WriteMeta;
}

export interface EngineOutcome {
  readonly granted: readonly { readonly campaignId: CampaignId; readonly items: readonly AwardItem[] }[];
  /** Campaigns that had already rewarded this purchase (redelivery, or another claim route). */
  readonly duplicates: readonly { readonly campaignId: CampaignId; readonly grantIds: readonly RewardGrantId[] }[];
  readonly skipped: readonly { readonly campaignId: CampaignId; readonly reason: Description }[];
  readonly evaluations: readonly CampaignEvaluation[];
}

/**
 * Evaluates every active campaign for one purchase and grants in priority order: each campaign's rules
 * run on the facts (pure), then stacking decides which matches may combine, and each award goes through
 * the atomic `grant` (caps under the campaign row lock). A campaign blocked by a cap does not count for
 * stacking, so the next one may still apply. Campaigns whose rules need a feature the plan lost are
 * skipped (a downgrade stops new rewards, never existing ones).
 */
export class RewardEngine {
  constructor(private readonly deps: EngineDeps) {}

  async run(request: EngineRequest): AsyncResult<EngineOutcome> {
    const active = await this.deps.campaigns.listActive(request.organizationId);
    if (!active.ok) return active;
    const features = new Map<FeatureKey, boolean>();
    const skipped: { campaignId: CampaignId; reason: Description }[] = [];
    const evaluations: CampaignEvaluation[] = [];
    for (const campaign of active.value) {
      const props = campaign.snapshot();
      if (request.campaignId !== null && props.id !== request.campaignId) continue;
      const missing = await this.missingFeature(request.organizationId, props.rules, features);
      if (missing !== null) {
        skipped.push({
          campaignId: props.id,
          reason: describeText('campaign.feature_not_in_plan', `The plan no longer includes ${missing}`, { feature: missing }),
        });
        continue;
      }
      evaluations.push(evaluateCampaign(props, request.facts, request.now, 'post_purchase', this.deps.registries));
    }
    const candidates = orderCandidates(evaluations.filter((e) => e.rewards.length > 0));
    const selected: StackingCandidate[] = [];
    const granted: { campaignId: CampaignId; items: readonly AwardItem[] }[] = [];
    const duplicates: { campaignId: CampaignId; grantIds: readonly RewardGrantId[] }[] = [];
    for (const candidate of candidates) {
      const campaignId = candidate.campaignId;
      const verdict = stackingVerdict(selected, candidate);
      if (!verdict.allowed) {
        skipped.push({ campaignId, reason: verdict.reason });
        continue;
      }
      const award = await buildAward(this.deps, {
        organizationId: request.organizationId,
        customerId: request.customerId,
        evaluation: candidate,
        facts: request.facts,
        source: request.source,
        stackingNote: verdict.reason,
        currency: this.deps.config.currency,
        now: request.now,
      });
      const outcome = await this.deps.awards.grant(award, request.meta);
      if (!outcome.ok) {
        if (!isCapError(outcome.error)) return err(outcome.error);
        skipped.push({
          campaignId,
          reason: describeText(`cap.${outcome.error.code.toLowerCase()}`, outcome.error.message, { code: outcome.error.code }),
        });
        continue;
      }
      selected.push(candidate);
      if (outcome.value.status === 'granted') granted.push({ campaignId, items: outcome.value.items });
      else duplicates.push({ campaignId, grantIds: outcome.value.grantIds });
    }
    this.deps.logger.info('rewards.evaluated', {
      organizationId: request.organizationId,
      source: request.source.type,
      sourceId: request.source.id,
      evaluated: evaluations.length,
      granted: granted.length,
      duplicates: duplicates.length,
      skipped: skipped.length,
    });
    return ok({ granted, duplicates, skipped, evaluations });
  }

  private async missingFeature(
    organizationId: OrganizationId,
    rules: Parameters<typeof requiredFeatures>[0],
    cache: Map<FeatureKey, boolean>,
  ): Promise<FeatureKey | null> {
    for (const feature of requiredFeatures(rules, this.deps.registries)) {
      let allowed = cache.get(feature);
      if (allowed === undefined) {
        allowed = await this.deps.entitlements.can(organizationId, feature);
        cache.set(feature, allowed);
      }
      if (!allowed) return feature;
    }
    return null;
  }
}
