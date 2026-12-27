import { type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type CampaignDto, type CampaignTransitionInput } from '../../contracts/campaigns';
import { transitionCampaign, type TransitionDeps } from './transition-campaign';

/**
 * Archives an ended campaign, or discards a draft.
 */
export class ArchiveCampaignUseCase {
  constructor(private readonly deps: TransitionDeps) {}

  execute(input: CampaignTransitionInput, ctx: ActorContext): AsyncResult<CampaignDto> {
    return transitionCampaign(this.deps, input, ctx, () => 'archive');
  }
}
