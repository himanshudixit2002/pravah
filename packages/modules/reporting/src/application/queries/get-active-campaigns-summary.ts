import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ListLimitInputSchema,
  type ActiveCampaignsDto,
  type ListLimitInput,
} from '../../contracts/dashboard';
import { requireReportAccess } from '../access';
import { type ReportingDeps } from '../deps';
import { toCampaignSummaryDto } from '../dto';
import { parseInput } from '../validate';

/** Running campaigns with their redemptions, cost and ROI (derived values as of the last refresh). */
export class GetActiveCampaignsSummaryQuery {
  constructor(private readonly deps: Pick<ReportingDeps, 'dashboard'>) {}

  async execute(input: ListLimitInput, ctx: ActorContext): AsyncResult<ActiveCampaignsDto> {
    const org = requireReportAccess(ctx);
    if (!org.ok) return org;
    const parsed = parseInput(ListLimitInputSchema, input);
    if (!parsed.ok) return parsed;
    const campaigns = await this.deps.dashboard.campaigns(
      org.value,
      ['active'],
      parsed.value.limit,
    );
    if (!campaigns.ok) return campaigns;
    return ok({ items: campaigns.value.map(toCampaignSummaryDto) });
  }
}
