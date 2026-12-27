import { type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type CampaignDto, type CampaignTransitionInput } from '../../contracts/campaigns';
import { transitionCampaign, type TransitionDeps } from './transition-campaign';

/**
 * Resumes a paused campaign (plan slot re-checked; refused once its end date passed).
 */
export class ResumeCampaignUseCase {
  constructor(private readonly deps: TransitionDeps) {}

  execute(input: CampaignTransitionInput, ctx: ActorContext): AsyncResult<CampaignDto> {
    return transitionCampaign(this.deps, input, ctx, () => 'resume');
  }
}
