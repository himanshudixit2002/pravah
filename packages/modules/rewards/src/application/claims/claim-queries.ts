import { asId, err, normalizePageRequest, ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { RewardsErrors } from '../../domain/errors';
import { PERMISSIONS } from '../../domain/types';
import {
  ClaimRefInputSchema,
  ListClaimsInputSchema,
  type ClaimDto,
  type ClaimPageDto,
  type ClaimRefInput,
  type ListClaimsInput,
  type ReviewClaimPageDto,
} from '../../contracts/claims';
import { requireMember } from '../access';
import { type RewardsDeps } from '../deps';
import { toClaimDto, toReviewClaimDto } from '../dto';
import { parseInput } from '../validate';

/** The review queue: claims waiting for a decision, riskiest first, with their explained risk. */
export class ListClaimsQueueQuery {
  constructor(private readonly deps: Pick<RewardsDeps, 'claims'>) {}

  async execute(input: ListClaimsInput, ctx: ActorContext): AsyncResult<ReviewClaimPageDto> {
    const orgId = requireMember(ctx, PERMISSIONS.claimReview);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListClaimsInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.claims.listQueue(orgId.value, normalizePageRequest(parsed.value));
    if (!page.ok) return page;
    return ok({ items: page.value.items.map(toReviewClaimDto), nextCursor: page.value.nextCursor });
  }
}

/** Customer side: my claims at every business, newest first, with rejection reasons. */
export class ListMyClaimsQuery {
  constructor(private readonly deps: Pick<RewardsDeps, 'claims'>) {}

  async execute(input: ListClaimsInput, ctx: ActorContext): AsyncResult<ClaimPageDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = parseInput(ListClaimsInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.claims.listForUser(actor.value, normalizePageRequest(parsed.value));
    if (!page.ok) return page;
    return ok({ items: page.value.items.map(toClaimDto), nextCursor: page.value.nextCursor });
  }
}

/** Customer side: one of my claims (realtime updates come through the claim events). */
export class GetClaimStatusQuery {
  constructor(private readonly deps: Pick<RewardsDeps, 'claims'>) {}

  async execute(input: ClaimRefInput, ctx: ActorContext): AsyncResult<ClaimDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = parseInput(ClaimRefInputSchema, input);
    if (!parsed.ok) return parsed;
    const claim = await this.deps.claims.findById(null, asId(parsed.value.claimId));
    if (!claim.ok) return claim;
    if (claim.value?.userId !== actor.value) return err(RewardsErrors.ClaimNotFound({ claimId: parsed.value.claimId }));
    return ok(toClaimDto(claim.value));
  }
}
