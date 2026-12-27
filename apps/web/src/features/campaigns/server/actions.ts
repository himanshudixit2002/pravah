'use server';

import { CommonErrors, FEATURE_KEYS, err, ok, type DomainError, type Result } from '@pravah/kernel';
import { z } from 'zod';
import {
  type CampaignDto,
  type RuleIssueDto,
  type SimulationDto,
  type ValidateRulesOutput,
} from '@/features/rewards/model/contracts';
import { type PlanAware } from '@/features/rewards/model/plan-aware';
import { planAware } from '@/features/rewards/server/plan-aware';
import { OrgSlugSchema, runRewards, runRewardsPlanAware } from '@/features/rewards/server/run';
import { defineAction } from '@/server/action';
import {
  SaveCampaignSchema,
  SimulateCampaignSchema,
  TransitionCampaignSchema,
  ValidateRulesSchema,
} from './schemas';

/** A save either stored the campaign or names the rule problems the server found. */
export type SaveCampaignOutcome =
  | { readonly status: 'saved'; readonly campaignId: string; readonly version: number }
  | { readonly status: 'invalid'; readonly issues: readonly RuleIssueDto[] };

const INVALID_CODES = new Set(['CAMPAIGN_INVALID', 'RULES_INVALID']);

function isRuleIssue(value: unknown): value is RuleIssueDto {
  return (
    typeof value === 'object' &&
    value !== null &&
    'path' in value &&
    'message' in value &&
    typeof value.path === 'string' &&
    typeof value.message === 'string'
  );
}

/**
 * The rule problems a refused save carries (`CAMPAIGN_INVALID` / `RULES_INVALID` with
 * `details.issues`), returned as data so the builder can point at the blocks; other failures pass.
 */
export async function withRuleIssues(
  result: Result<CampaignDto, DomainError>,
): Promise<Result<SaveCampaignOutcome, DomainError>> {
  if (result.ok) {
    return ok({ status: 'saved', campaignId: result.value.id, version: result.value.version });
  }
  const issues = result.error.details.issues;
  if (INVALID_CODES.has(result.error.code) && Array.isArray(issues)) {
    return ok({ status: 'invalid', issues: issues.filter(isRuleIssue) });
  }
  return result;
}

/** The builder's live check: every problem with its path, and the plan features the rules need. */
export const validateRulesAction = defineAction(
  ValidateRulesSchema,
  async ({ orgSlug, rules }, context) =>
    runRewards<ValidateRulesOutput>(
      orgSlug,
      context,
      (rewards, { ctx }) => rewards.validateRules.execute({ rules }, ctx),
      { refresh: false },
    ),
  { name: 'validateCampaignRules' },
);

/** Creates (from a template or blank) or updates a campaign from the builder. */
export const saveCampaignAction = defineAction(
  SaveCampaignSchema,
  async (input, context) =>
    runRewardsPlanAware<SaveCampaignOutcome>(input.orgSlug, context, async (rewards, { ctx }) => {
      if ('campaignId' in input) {
        return withRuleIssues(
          await rewards.updateCampaign.execute(
            { campaignId: input.campaignId, expectedVersion: input.expectedVersion, settings: input.settings },
            ctx,
          ),
        );
      }
      return withRuleIssues(
        await rewards.createCampaign.execute(
          { templateKey: input.templateKey, settings: input.settings },
          ctx,
        ),
      );
    }),
  { name: 'saveCampaign' },
);

/**
 * Moves a campaign through its workflow (schedule, activate, pause, resume, end, archive). The
 * plan's active-campaign limit answers with the upgrade offer, right when it is hit.
 */
export const transitionCampaignAction = defineAction(
  TransitionCampaignSchema,
  async ({ orgSlug, campaignId, expectedVersion, event }, context) =>
    runRewardsPlanAware<CampaignDto>(orgSlug, context, (rewards, { ctx }) => {
      const input = { campaignId, expectedVersion };
      switch (event) {
        case 'activate':
          return rewards.activateCampaign.execute(input, ctx);
        case 'pause':
          return rewards.pauseCampaign.execute(input, ctx);
        case 'resume':
          return rewards.resumeCampaign.execute(input, ctx);
        case 'end':
          return rewards.endCampaign.execute(input, ctx);
        case 'archive':
          return rewards.archiveCampaign.execute(input, ctx);
      }
    }),
  { name: 'transitionCampaign' },
);

/** Replays recent invoices against a campaign (plan feature `campaign_simulation`). */
export const simulateCampaignAction = defineAction(
  SimulateCampaignSchema,
  async ({ orgSlug, campaignId, days, redemptionRateBasisPoints }, context) =>
    runRewardsPlanAware<SimulationDto>(orgSlug, context, (rewards, { ctx }) =>
      rewards.simulateCampaign.execute({ campaignId, days, redemptionRateBasisPoints }, ctx),
    ),
  { name: 'simulateCampaign' },
);

/**
 * The upgrade offer for a plan feature the member just reached for (a locked reward in the
 * builder's palette): always an "upgrade" outcome, with the cheapest plan that unlocks it.
 */
export const loadFeatureUpgradeAction = defineAction(
  z.object({ orgSlug: OrgSlugSchema, feature: z.enum(FEATURE_KEYS) }),
  async ({ orgSlug, feature }, { orgActor, container }): Promise<Result<PlanAware<never>, DomainError>> => {
    const [actor, resolved] = await Promise.all([orgActor(orgSlug), container()]);
    return planAware<never>(err(CommonErrors.FeatureNotInPlan({ feature })), resolved, actor.ctx);
  },
  { name: 'loadFeatureUpgrade' },
);
