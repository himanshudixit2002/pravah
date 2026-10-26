import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ListMyReportsInputSchema,
  type ListMyReportsInput,
  type ModerationPageDto,
} from '../../contracts/moderation';
import { type PlatformAdminDeps } from '../deps';
import { mapPage, toModerationCaseDto } from '../dto';
import { pageRequestOf, parseInput } from '../validate';

/** The signed-in user's own reports and how they were decided, newest first. */
export class ListMyReportsQuery {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'moderation'>) {}

  async execute(input: ListMyReportsInput, ctx: ActorContext): AsyncResult<ModerationPageDto> {
    const reporter = requireActor(ctx);
    if (!reporter.ok) return reporter;
    const parsed = parseInput(ListMyReportsInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.moderation.listByReporter(
      reporter.value,
      pageRequestOf(parsed.value),
    );
    if (!page.ok) return page;
    return ok(mapPage(page.value, toModerationCaseDto));
  }
}
