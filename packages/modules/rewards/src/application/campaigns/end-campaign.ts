import { type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type CampaignDto, type CampaignTransitionInput } from '../../contracts/campaigns';
import { transitionCampaign, type TransitionDeps } from './transition-campaign';

/**
 * Ends a campaign by hand (reason `manual`); issued vouchers stay redeemable until they expire.
 */
export class EndCampaignUseCase {
  constructor(private readonly deps: TransitionDeps) {}

  execute(input: CampaignTransitionInput, ctx: ActorContext): AsyncResult<CampaignDto> {
    return transitionCampaign(this.deps, input, ctx, () => 'end', 'manual');
  }
}
