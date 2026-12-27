import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type BusinessReviewPageDto } from '../../contracts/dtos';
import {
  ListOrganizationReviewsInputSchema,
  type ListOrganizationReviewsInput,
} from '../../contracts/inputs';
import { requireReviewManager } from '../access';
import { type ReviewsDeps } from '../deps';
import { recordKeys, toBusinessReviewDto, toPage } from '../dto';
import { pageWindow, parseInput } from '../validate';

/**
 * The dashboard's reviews page (`review.reply`): every review about the business and its products,
 * any status, newest first, optionally filtered by status or subject, with replies and edit history.
 */
export class ListOrganizationReviewsQuery {
  constructor(private readonly deps: Pick<ReviewsDeps, 'readModel'>) {}

  async execute(
    input: ListOrganizationReviewsInput,
    ctx: ActorContext,
  ): AsyncResult<BusinessReviewPageDto> {
    const manager = requireReviewManager(ctx);
    if (!manager.ok) return manager;
    const parsed = parseInput(ListOrganizationReviewsInputSchema, input);
    if (!parsed.ok) return parsed;
    const window = pageWindow(parsed.value, 'recent');
    if (!window.ok) return window;
    const rows = await this.deps.readModel.listForOrganization(manager.value.organizationId, {
      status: parsed.value.status ?? null,
      subjectType: parsed.value.subjectType ?? null,
      subjectId: parsed.value.subjectId?.toLowerCase() ?? null,
      cursor: window.value.cursor,
      limit: window.value.page.limit + 1,
    });
    if (!rows.ok) return rows;
    return ok(
      toPage(rows.value, window.value.page.limit, 'recent', recordKeys, toBusinessReviewDto),
    );
  }
}
