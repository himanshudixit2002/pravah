import {
  ok,
  type ActorContext,
  type AsyncResult,
  type DomainError,
  type Result,
} from '@pravah/kernel';
import {
  ListReportsInputSchema,
  type ListReportsInput,
  type ReportDescriptorDto,
} from '../../contracts/reports';
import { requireReportAccess } from '../access';
import { canRun, describeReport, type ReportRegistry } from '../report-registry';
import { parseInput } from '../validate';

/** The report center: every registered report the member may run, with its parameter schema. */
export class ListReportsQuery {
  constructor(private readonly registry: ReportRegistry) {}

  execute(input: ListReportsInput, ctx: ActorContext): AsyncResult<readonly ReportDescriptorDto[]> {
    return Promise.resolve(this.list(input, ctx));
  }

  private list(
    input: ListReportsInput,
    ctx: ActorContext,
  ): Result<readonly ReportDescriptorDto[], DomainError> {
    const org = requireReportAccess(ctx);
    if (!org.ok) return org;
    const parsed = parseInput(ListReportsInputSchema, input);
    if (!parsed.ok) return parsed;
    return ok(
      this.registry
        .list(parsed.value.category)
        .filter((definition) => canRun(definition, ctx))
        .map(describeReport),
    );
  }
}
