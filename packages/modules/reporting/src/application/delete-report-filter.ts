import { asId, err, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { DeleteReportFilterInputSchema, type DeleteReportFilterInput } from '../contracts/reports';
import { ReportingErrors } from '../domain/errors';
import { requireReportAccess } from './access';
import { type ReportingDeps } from './deps';
import { parseInput } from './validate';

/** Deletes one of the member's own saved filters; someone else's looks like it does not exist. */
export class DeleteReportFilterUseCase {
  constructor(private readonly deps: Pick<ReportingDeps, 'filters'>) {}

  async execute(input: DeleteReportFilterInput, ctx: ActorContext): AsyncResult<void> {
    const org = requireReportAccess(ctx);
    if (!org.ok) return org;
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const parsed = parseInput(DeleteReportFilterInputSchema, input);
    if (!parsed.ok) return parsed;
    const id = asId<'SavedFilterId'>(parsed.value.filterId);
    const found = await this.deps.filters.find(org.value, id);
    if (!found.ok) return found;
    if (found.value?.userId !== user.value) {
      return err(ReportingErrors.FilterNotFound({ filterId: id }));
    }
    return this.deps.filters.delete(org.value, id);
  }
}
