import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ListJobRunsInputSchema,
  type JobRunPageDto,
  type ListJobRunsInput,
} from '../../contracts/operations';
import { requireAdmin } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { mapPage, toJobRunDto } from '../dto';
import { pageRequestOf, parseInput } from '../validate';

/** Job run history (`admin_jobs`), newest first, by job name and status. */
export class ListJobRunsQuery {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'jobs'>) {}

  async execute(input: ListJobRunsInput, ctx: ActorContext): AsyncResult<JobRunPageDto> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(ListJobRunsInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.jobs.list(
      { name: parsed.value.name, status: parsed.value.status },
      pageRequestOf(parsed.value),
    );
    if (!page.ok) return page;
    return ok(mapPage(page.value, toJobRunDto));
  }
}
