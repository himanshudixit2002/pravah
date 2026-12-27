import { type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type CampaignDto, type CampaignTransitionInput } from '../../contracts/campaigns';
import { transitionCampaign, type TransitionDeps } from './transition-campaign';

/**
 * Publishes a draft (or starts a scheduled campaign now): `activate` when its start has passed,
 * otherwise `schedule` (a scheduled campaign keeps its plan slot and the tick starts it on time).
 */
export class ActivateCampaignUseCase {
  constructor(private readonly deps: TransitionDeps) {}

  execute(input: CampaignTransitionInput, ctx: ActorContext): AsyncResult<CampaignDto> {
    return transitionCampaign(this.deps, input, ctx, (campaign, now) => (campaign.status === 'scheduled' ? 'activate' : campaign.publishEvent(now)));
  }
}
