import { normalizePageRequest, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { campaignTemplates } from '../../domain/campaign/templates';
import { PERMISSIONS } from '../../domain/types';
import {
  CampaignRefInputSchema,
  ListCampaignsInputSchema,
  type CampaignAnalyticsDto,
  type CampaignDto,
  type CampaignPageDto,
  type CampaignRefInput,
  type ListCampaignsInput,
  type TemplateDto,
} from '../../contracts/campaigns';
import { requireAnyPermission } from '../access';
import { type RewardsDeps } from '../deps';
import { toAnalyticsDto, toCampaignDto, toTemplateDto } from '../dto';
import { parseInput } from '../validate';
import { loadCampaign } from './support';

/** Readers of campaigns: marketers, cashiers (to redeem) and claim reviewers. */
const READERS = [PERMISSIONS.campaignView, PERMISSIONS.voucherRedeem, PERMISSIONS.claimReview];

export class GetCampaignQuery {
  constructor(private readonly deps: Pick<RewardsDeps, 'campaigns'>) {}

  async execute(input: CampaignRefInput, ctx: ActorContext): AsyncResult<CampaignDto> {
    const orgId = requireAnyPermission(ctx, READERS);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CampaignRefInputSchema, input);
    if (!parsed.ok) return parsed;
    const campaign = await loadCampaign(this.deps.campaigns, orgId.value, parsed.value.campaignId);
    return campaign.ok ? ok(toCampaignDto(campaign.value)) : campaign;
  }
}

/** Campaigns newest first (keyset on created_at, id), optionally by status or name. */
export class ListCampaignsQuery {
  constructor(private readonly deps: Pick<RewardsDeps, 'campaigns'>) {}

  async execute(input: ListCampaignsInput, ctx: ActorContext): AsyncResult<CampaignPageDto> {
    const orgId = requireAnyPermission(ctx, READERS);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListCampaignsInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.campaigns.list(
      orgId.value,
      { status: parsed.value.status, search: parsed.value.search },
      normalizePageRequest(parsed.value),
    );
    if (!page.ok) return page;
    return ok({ items: page.value.items.map(toCampaignDto), nextCursor: page.value.nextCursor });
  }
}

/** Issued, claimed, redeemed and expired counts, cost, attributed revenue, ROI, branches. */
export class GetCampaignAnalyticsQuery {
  constructor(private readonly deps: Pick<RewardsDeps, 'campaigns'>) {}

  async execute(input: CampaignRefInput, ctx: ActorContext): AsyncResult<CampaignAnalyticsDto> {
    const orgId = requireAnyPermission(ctx, [PERMISSIONS.campaignView]);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CampaignRefInputSchema, input);
    if (!parsed.ok) return parsed;
    const campaign = await loadCampaign(this.deps.campaigns, orgId.value, parsed.value.campaignId);
    if (!campaign.ok) return campaign;
    const analytics = await this.deps.campaigns.analytics(orgId.value, campaign.value.id);
    return analytics.ok ? ok(toAnalyticsDto(analytics.value)) : analytics;
  }
}

/** The ten ready-made campaigns, for the builder's gallery. */
export class ListTemplatesQuery {
  execute(_input: Record<string, never>, ctx: ActorContext): AsyncResult<TemplateDto[]> {
    const orgId = requireAnyPermission(ctx, [PERMISSIONS.campaignManage, PERMISSIONS.campaignView]);
    if (!orgId.ok) return Promise.resolve(orgId);
    return Promise.resolve(ok(campaignTemplates.map(toTemplateDto)));
  }
}
