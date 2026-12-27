import {
  CommonErrors,
  asId,
  ensureFeature,
  err,
  ok,
  type AsyncResult,
  type EntitlementService,
  type OrganizationId,
} from '@pravah/kernel';
import { type Campaign } from '../../domain/campaign/campaign';
import { RewardsErrors } from '../../domain/errors';
import { type CampaignRepository } from '../../domain/ports';
import { type RuleRegistries } from '../../domain/rules/registry';
import { type RuleSet } from '../../domain/rules/types';
import { requiredFeatures } from '../../domain/rules/validate';
import { type CampaignEvent } from '../../domain/types';
import { SLOT_TAKING_EVENTS } from '../../domain/campaign/status';

/** Every plan feature the rules need (vouchers, gifts, instant win, ...): first missing one fails. */
export async function ensureRuleFeatures(
  entitlements: EntitlementService,
  organizationId: OrganizationId,
  rules: RuleSet,
  registries: RuleRegistries,
): AsyncResult<void> {
  for (const feature of requiredFeatures(rules, registries)) {
    const allowed = await ensureFeature(entitlements, organizationId, feature);
    if (!allowed.ok) return allowed;
  }
  return ok();
}

export async function loadCampaign(
  campaigns: CampaignRepository,
  organizationId: OrganizationId,
  id: string,
): AsyncResult<Campaign> {
  const found = await campaigns.findById(organizationId, asId<'CampaignId'>(id));
  if (!found.ok) return found;
  return found.value === null ? err(RewardsErrors.CampaignNotFound({ campaignId: id })) : ok(found.value);
}

/**
 * The plan's `active_campaigns` limit, checked before a slot-taking event (schedule, activate,
 * resume). Scheduled campaigns hold their slot, so publishing never over-commits; the SQL function
 * re-checks under a per-organization lock.
 */
export async function ensureCampaignSlot(
  deps: { readonly entitlements: EntitlementService; readonly campaigns: CampaignRepository },
  campaign: Campaign,
  event: CampaignEvent,
): AsyncResult<void> {
  if (!SLOT_TAKING_EVENTS.includes(event)) return ok();
  const p = campaign.snapshot();
  const status = await deps.entitlements.limit(p.organizationId, 'active_campaigns');
  if (status.limit === null) return ok();
  const used = await deps.campaigns.countSlotHolders(p.organizationId, p.id);
  if (!used.ok) return used;
  return used.value + 1 > status.limit
    ? err(CommonErrors.LimitExceeded({ limit: 'active_campaigns', max: status.limit, used: used.value }))
    : ok();
}
