import { ensureFeature, err, ok, type ActorContext, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type CampaignProps } from '../../domain/campaign/campaign';
import { simulateCampaign, type SimulatedPurchase } from '../../domain/campaign/simulation';
import { type CustomerProfileFacts, type HistoricalPurchase } from '../../domain/ports';
import { leavesOf } from '../../domain/rules/validate';
import { PERMISSIONS } from '../../domain/types';
import {
  SimulateCampaignInputSchema,
  type SimulateCampaignInput,
  type SimulationDto,
} from '../../contracts/campaigns';
import { requireAnyPermission } from '../access';
import { type RewardsDeps } from '../deps';
import { moneyDto } from '../dto';
import { factsForPurchase } from '../evaluation/facts';
import { parseInput } from '../validate';
import { loadCampaign } from './support';

const PROFILE_CONDITIONS = new Set(['customer_segment', 'birthday']);

/** Segment and birthday facts cost a lookup per customer: fetch them only when the campaign uses them. */
function needsProfiles(campaign: CampaignProps): boolean {
  return (
    campaign.eligibility.segmentIds.length > 0 ||
    campaign.rules.rules.some((r) => leavesOf(r).some((l) => PROFILE_CONDITIONS.has(l.type)))
  );
}

/**
 * Replays the last N days of real invoices (rewards' purchase ledger, built from `InvoiceIssued`, with
 * each purchase's history as it was then) against a campaign, as if it had been active: projected
 * awards, vouchers, cost and expected redemptions under a redemption-rate assumption. Plan feature
 * `campaign_simulation`. Segments are today's (memberships are not historised).
 */
export class SimulateCampaignUseCase {
  constructor(
    private readonly deps: Pick<RewardsDeps, 'campaigns' | 'history' | 'customers' | 'entitlements' | 'registries' | 'config'>,
  ) {}

  async execute(input: SimulateCampaignInput, ctx: ActorContext): AsyncResult<SimulationDto> {
    const orgId = requireAnyPermission(ctx, [PERMISSIONS.campaignManage, PERMISSIONS.campaignView]);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(SimulateCampaignInputSchema, input);
    if (!parsed.ok) return parsed;
    const feature = await ensureFeature(this.deps.entitlements, orgId.value, 'campaign_simulation');
    if (!feature.ok) return feature;
    const campaign = await loadCampaign(this.deps.campaigns, orgId.value, parsed.value.campaignId);
    if (!campaign.ok) return campaign;
    const now = ctx.clock.now();
    const from = new Date(now.getTime() - parsed.value.days * 86_400_000);
    const limit = this.deps.config.maxSimulationPurchases;
    const history = await this.deps.history.history(orgId.value, from, now, limit + 1);
    if (!history.ok) return history;
    const truncated = history.value.length > limit;
    const purchases = history.value.slice(0, limit);
    const props = campaign.value.snapshot();
    const profiles = needsProfiles(props)
      ? await this.profiles(orgId.value, purchases)
      : ok(new Map<string, CustomerProfileFacts>());
    if (!profiles.ok) return profiles;
    const simulated: SimulatedPurchase[] = purchases.map((h) => {
      const profile = h.purchase.customerId === null ? null : (profiles.value.get(h.purchase.customerId) ?? null);
      return {
        invoiceId: h.purchase.invoiceId,
        customerId: h.purchase.customerId,
        facts: factsForPurchase(h.purchase, h.prior, profile, props.currency, { kind: 'invoice', referralRole: null }),
      };
    });
    const result = simulateCampaign(
      { campaign: props, purchases: simulated, redemptionRateBasisPoints: parsed.value.redemptionRateBasisPoints, now },
      this.deps.registries,
    );
    return ok({
      campaignId: props.id,
      from: from.toISOString(),
      to: now.toISOString(),
      redemptionRateBasisPoints: parsed.value.redemptionRateBasisPoints,
      purchasesEvaluated: result.purchasesEvaluated,
      purchasesMatched: result.purchasesMatched,
      awards: result.awards,
      vouchers: result.vouchers,
      voucherValue: moneyDto(result.voucherValue),
      drawEntries: result.drawEntries,
      points: result.points,
      instantWinPlays: result.instantWinPlays,
      projectedCost: moneyDto(result.projectedCost),
      expectedRedemptions: result.expectedRedemptions,
      expectedCost: moneyDto(result.expectedCost),
      cappedBy: result.cappedBy,
      byRule: { ...result.byRule },
      withoutCustomer: result.withoutCustomer,
      truncated,
    });
  }

  private async profiles(
    organizationId: OrganizationId,
    purchases: readonly HistoricalPurchase[],
  ): AsyncResult<Map<string, CustomerProfileFacts>> {
    const out = new Map<string, CustomerProfileFacts>();
    const ids = [...new Set(purchases.map((p) => p.purchase.customerId).filter((id) => id !== null))];
    for (const id of ids) {
      const facts = await this.deps.customers.forCustomer(organizationId, id);
      if (!facts.ok) return err(facts.error);
      if (facts.value !== null) out.set(id, facts.value);
    }
    return ok(out);
  }
}
