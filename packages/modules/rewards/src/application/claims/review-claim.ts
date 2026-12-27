import { asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { RewardsErrors } from '../../domain/errors';
import { PERMISSIONS } from '../../domain/types';
import { ReviewClaimInputSchema, type ReviewClaimDto, type ReviewClaimInput } from '../../contracts/claims';
import { checkVersion, metaOf, requireMember } from '../access';
import { type RewardsDeps } from '../deps';
import { toReviewClaimDto } from '../dto';
import { parseInput } from '../validate';

/**
 * A reviewer (`claim.review`) approves or rejects a queued claim; a rejection always carries the reason
 * the customer will see. Approval emits `ClaimApproved`, whose handler grants rewards "as if invoice"
 * (idempotent per purchase fingerprint), so a double click can never double-reward.
 */
export class ReviewClaimUseCase {
  constructor(private readonly deps: Pick<RewardsDeps, 'claims'>) {}

  async execute(input: ReviewClaimInput, ctx: ActorContext): AsyncResult<ReviewClaimDto> {
    const orgId = requireMember(ctx, PERMISSIONS.claimReview);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ReviewClaimInputSchema, input);
    if (!parsed.ok) return parsed;
    const v = parsed.value;
    const claim = await this.deps.claims.findById(orgId.value, asId(v.claimId));
    if (!claim.ok) return claim;
    if (claim.value === null) return err(RewardsErrors.ClaimNotFound({ claimId: v.claimId }));
    const version = checkVersion(claim.value.version, v.expectedVersion, 'claim');
    if (!version.ok) return version;
    const decided = await this.deps.claims.decide(
      orgId.value,
      claim.value.id,
      v.decision === 'approve' ? { decision: 'approve', reason: v.reason ?? null } : { decision: 'reject', reason: v.reason },
      v.expectedVersion,
      metaOf(ctx),
    );
    return decided.ok ? ok(toReviewClaimDto(decided.value)) : decided;
  }
}
