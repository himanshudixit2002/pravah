import { type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type CampaignDto, type CampaignTransitionInput } from '../../contracts/campaigns';
import { transitionCampaign, type TransitionDeps } from './transition-campaign';

/**
 * Pauses an active campaign: it stops granting; vouchers already issued stay valid.
 */
export class PauseCampaignUseCase {
  constructor(private readonly deps: TransitionDeps) {}

  execute(input: CampaignTransitionInput, ctx: ActorContext): AsyncResult<CampaignDto> {
    return transitionCampaign(this.deps, input, ctx, () => 'pause');
  }
}
