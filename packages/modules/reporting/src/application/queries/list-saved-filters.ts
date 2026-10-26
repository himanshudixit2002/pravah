import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ListSavedFiltersInputSchema,
  type ListSavedFiltersInput,
  type SavedFilterDto,
} from '../../contracts/reports';
import { requireReportAccess } from '../access';
import { type ReportingDeps } from '../deps';
import { toSavedFilterDto } from '../dto';
import { parseInput } from '../validate';

/** The member's own saved filters, optionally for one report. */
export class ListSavedFiltersQuery {
  constructor(private readonly deps: Pick<ReportingDeps, 'filters'>) {}

  async execute(
    input: ListSavedFiltersInput,
    ctx: ActorContext,
  ): AsyncResult<readonly SavedFilterDto[]> {
    const org = requireReportAccess(ctx);
    if (!org.ok) return org;
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const parsed = parseInput(ListSavedFiltersInputSchema, input);
    if (!parsed.ok) return parsed;
    const filters = await this.deps.filters.list(
      org.value,
      user.value,
      parsed.value.reportId ?? null,
    );
    return filters.ok ? ok(filters.value.map(toSavedFilterDto)) : filters;
  }
}
