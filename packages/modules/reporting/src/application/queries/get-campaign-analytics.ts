import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  GetCampaignAnalyticsInputSchema,
  type CampaignAnalyticsDto,
  type GetCampaignAnalyticsInput,
} from '../../contracts/analytics';
import {
  NO_BRANCH_KEY,
  funnelStages,
  redemptionRateBasisPoints,
  roiBasisPoints,
} from '../../domain/campaigns';
import { ReportingErrors } from '../../domain/errors';
import { requireReportAccess } from '../access';
import { type ReportingDeps } from '../deps';
import { basisPoints, moneyDto } from '../dto';
import { parseInput } from '../validate';

/**
 * Funnel counters, redemption rate, reward cost against attributed revenue (ROI), new versus
 * returning customers and per-branch performance. Derived values are computed now for this one
 * campaign rather than read from the last refresh.
 */
export class GetCampaignAnalyticsQuery {
  constructor(private readonly deps: Pick<ReportingDeps, 'dashboard' | 'calendar'>) {}

  async execute(
    input: GetCampaignAnalyticsInput,
    ctx: ActorContext,
  ): AsyncResult<CampaignAnalyticsDto> {
    const org = requireReportAccess(ctx);
    if (!org.ok) return org;
    const parsed = parseInput(GetCampaignAnalyticsInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.dashboard.campaignAnalytics(org.value, parsed.value.campaignId);
    if (!found.ok) return found;
    const c = found.value;
    if (c === null)
      return err(ReportingErrors.CampaignNotFound({ campaignId: parsed.value.campaignId }));
    const currency = c.currency ?? this.deps.calendar.currency;
    return ok({
      campaignId: c.campaignId,
      name: c.name,
      templateKey: c.templateKey,
      status: c.status,
      startsAt: c.startsAt?.toISOString() ?? null,
      endsAt: c.endsAt?.toISOString() ?? null,
      currency,
      counters: { ...c.counters },
      funnel: [...funnelStages(c.counters)],
      redemptionRateBasisPoints: basisPoints(redemptionRateBasisPoints(c)),
      rewardCost: moneyDto(c.rewardCost, currency),
      attributedRevenue: moneyDto(c.derived.attributedRevenue, currency),
      roiBasisPoints: basisPoints(roiBasisPoints(c.derived.attributedRevenue, c.rewardCost)),
      newCustomers: c.derived.newCustomers,
      returningCustomers: c.derived.returningCustomers,
      byBranch: Object.entries(c.byBranch)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, performance]) => ({
          branchId: key === NO_BRANCH_KEY ? null : key,
          redeemed: performance.redeemed,
          rewardCost: moneyDto(performance.rewardCost, currency),
        })),
    });
  }
}
