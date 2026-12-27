import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type OwnReviewPageDto } from '../../contracts/dtos';
import { ListMyReviewsInputSchema, type ListMyReviewsInput } from '../../contracts/inputs';
import { type ReviewsDeps } from '../deps';
import { recordKeys, toOwnReviewDto, toPage } from '../dto';
import { pageWindow, parseInput } from '../validate';

/**
 * "Reviews I wrote" across every business, newest first, with the edit window and history. The
 * author's own deletions are left out; reviews moderators removed stay listed with the reason.
 */
export class ListMyReviewsQuery {
  constructor(private readonly deps: Pick<ReviewsDeps, 'readModel'>) {}

  async execute(input: ListMyReviewsInput, ctx: ActorContext): AsyncResult<OwnReviewPageDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = parseInput(ListMyReviewsInputSchema, input);
    if (!parsed.ok) return parsed;
    const window = pageWindow(parsed.value, 'recent');
    if (!window.ok) return window;
    const rows = await this.deps.readModel.listByAuthor(actor.value, {
      cursor: window.value.cursor,
      limit: window.value.page.limit + 1,
    });
    if (!rows.ok) return rows;
    const now = ctx.clock.now();
    return ok(
      toPage(rows.value, window.value.page.limit, 'recent', recordKeys, (record) =>
        toOwnReviewDto(record, now),
      ),
    );
  }
}
