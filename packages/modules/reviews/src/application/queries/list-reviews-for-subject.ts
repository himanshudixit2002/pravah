import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type ReviewPageDto } from '../../contracts/dtos';
import {
  ListReviewsForSubjectInputSchema,
  type ListReviewsForSubjectInput,
} from '../../contracts/inputs';
import { type ReviewsDeps } from '../deps';
import { toPage, toReviewDto, viewKeys } from '../dto';
import { pageWindow, parseInput } from '../validate';

/**
 * The public listing of a business's or product's published reviews (anyone, signed in or not):
 * sorted by recent, highest, lowest or most helpful, keyset-paged, author names masked.
 */
export class ListReviewsForSubjectQuery {
  constructor(private readonly deps: Pick<ReviewsDeps, 'readModel'>) {}

  async execute(input: ListReviewsForSubjectInput, ctx: ActorContext): AsyncResult<ReviewPageDto> {
    const parsed = parseInput(ListReviewsForSubjectInputSchema, input);
    if (!parsed.ok) return parsed;
    const { subjectType, subjectId, sort } = parsed.value;
    const window = pageWindow(parsed.value, sort);
    if (!window.ok) return window;
    const rows = await this.deps.readModel.listForSubject(
      {
        subject: { subjectType, subjectId: subjectId.toLowerCase() },
        sort,
        cursor: window.value.cursor,
        limit: window.value.page.limit + 1,
      },
      ctx.actorId,
    );
    if (!rows.ok) return rows;
    return ok(toPage(rows.value, window.value.page.limit, sort, viewKeys, toReviewDto));
  }
}
