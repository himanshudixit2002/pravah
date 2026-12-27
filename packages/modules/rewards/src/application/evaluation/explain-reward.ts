import { asId, err, hasPermission, ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { RewardsErrors } from '../../domain/errors';
import { PERMISSIONS } from '../../domain/types';
import { ExplainRewardInputSchema, type ExplainRewardDto, type ExplainRewardInput } from '../../contracts/wallet';
import { type RewardsDeps } from '../deps';
import { toGrantDto, toTraceDto } from '../dto';
import { parseInput } from '../validate';

/**
 * "Why did I get this?": the grant and the stored trace of the evaluation that produced it (facts the
 * rules saw, every condition outcome, stacking). Business members with `campaign.view` read their
 * organization's grants; a customer reads only grants made to their own linked customer record.
 */
export class ExplainRewardQuery {
  constructor(private readonly deps: Pick<RewardsDeps, 'awards' | 'traces' | 'claimants'>) {}

  async execute(input: ExplainRewardInput, ctx: ActorContext): AsyncResult<ExplainRewardDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = parseInput(ExplainRewardInputSchema, input);
    if (!parsed.ok) return parsed;
    const business = ctx.organizationId !== null && hasPermission(ctx, PERMISSIONS.campaignView);
    const grant = await this.deps.awards.findGrant(business ? ctx.organizationId : null, asId(parsed.value.grantId));
    if (!grant.ok) return grant;
    const notFound = err(RewardsErrors.GrantNotFound({ grantId: parsed.value.grantId }));
    if (grant.value === null) return notFound;
    if (!business) {
      const mine = await this.deps.claimants.customerFor(grant.value.organizationId, actor.value);
      if (!mine.ok) return mine;
      if (mine.value !== grant.value.customerId) return notFound;
    }
    const trace = await this.deps.traces.find(grant.value.organizationId, grant.value.traceId);
    if (!trace.ok) return trace;
    return ok({ grant: toGrantDto(grant.value), trace: trace.value === null ? null : toTraceDto(trace.value) });
  }
}
