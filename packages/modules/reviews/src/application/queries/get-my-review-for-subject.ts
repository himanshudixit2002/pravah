import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type OwnReviewDto } from '../../contracts/dtos';
import { SubjectInputSchema, type SubjectInput } from '../../contracts/inputs';
import { type ReviewsDeps } from '../deps';
import { toOwnReviewDto } from '../dto';
import { parseInput } from '../validate';

/**
 * The caller's live review of one subject, or `null`: a storefront shows "edit your review"
 * instead of "write a review" (one review per subject).
 */
export class GetMyReviewForSubjectQuery {
  constructor(private readonly deps: Pick<ReviewsDeps, 'readModel'>) {}

  async execute(input: SubjectInput, ctx: ActorContext): AsyncResult<OwnReviewDto | null> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = parseInput(SubjectInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.readModel.findByAuthorAndSubject(actor.value, {
      subjectType: parsed.value.subjectType,
      subjectId: parsed.value.subjectId.toLowerCase(),
    });
    if (!found.ok) return found;
    return ok(found.value === null ? null : toOwnReviewDto(found.value, ctx.clock.now()));
  }
}
