import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  SaveReportFilterInputSchema,
  type SaveReportFilterInput,
  type SavedFilterDto,
} from '../contracts/reports';
import { validateFilterName } from '../domain/saved-filter';
import { requireReportAccess } from './access';
import { type ReportingDeps } from './deps';
import { toSavedFilterDto } from './dto';
import { type ReportRegistry } from './report-registry';
import { prepareReport } from './report-runner';
import { parseInput } from './validate';

/** Saves a named set of parameters, validated against the report's own schema. */
export class SaveReportFilterUseCase {
  constructor(
    private readonly deps: Pick<ReportingDeps, 'filters' | 'ids'>,
    private readonly registry: ReportRegistry,
  ) {}

  async execute(input: SaveReportFilterInput, ctx: ActorContext): AsyncResult<SavedFilterDto> {
    const org = requireReportAccess(ctx);
    if (!org.ok) return org;
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const parsed = parseInput(SaveReportFilterInputSchema, input);
    if (!parsed.ok) return parsed;
    const name = validateFilterName(parsed.value.name);
    if (!name.ok) return name;
    const prepared = prepareReport(this.registry, parsed.value.reportId, parsed.value.params, ctx);
    if (!prepared.ok) return prepared;
    const saved = await this.deps.filters.create({
      id: this.deps.ids.next<'SavedFilterId'>(),
      organizationId: org.value,
      userId: user.value,
      reportId: parsed.value.reportId,
      name: name.value,
      params: parsed.value.params,
      createdAt: ctx.clock.now(),
    });
    return saved.ok ? ok(toSavedFilterDto(saved.value)) : saved;
  }
}
