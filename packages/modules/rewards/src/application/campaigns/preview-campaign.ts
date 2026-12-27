import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { buildPreview } from '../../domain/campaign/preview';
import { PERMISSIONS } from '../../domain/types';
import { CampaignRefInputSchema, type CampaignPreviewDto, type CampaignRefInput } from '../../contracts/campaigns';
import { requireAnyPermission } from '../access';
import { type RewardsDeps } from '../deps';
import { toPreviewDto } from '../dto';
import { parseInput } from '../validate';
import { loadCampaign } from './support';

/** What the customer will see: the builder's live preview (no budgets, counters or internal settings). */
export class PreviewCampaignUseCase {
  constructor(private readonly deps: Pick<RewardsDeps, 'campaigns' | 'registries'>) {}

  async execute(input: CampaignRefInput, ctx: ActorContext): AsyncResult<CampaignPreviewDto> {
    const orgId = requireAnyPermission(ctx, [PERMISSIONS.campaignView, PERMISSIONS.campaignManage]);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CampaignRefInputSchema, input);
    if (!parsed.ok) return parsed;
    const campaign = await loadCampaign(this.deps.campaigns, orgId.value, parsed.value.campaignId);
    if (!campaign.ok) return campaign;
    return ok(toPreviewDto(buildPreview(campaign.value.snapshot(), this.deps.registries)));
  }
}
