import {
  err,
  hasPermission,
  ok,
  type ActorContext,
  type AsyncResult,
  type DomainError,
  type Result,
} from '@pravah/kernel';
import { z } from 'zod';
import {
  ReportIdSchema,
  type ReportCategory,
  type ReportDescriptorDto,
} from '../contracts/reports';
import { ReportingErrors } from '../domain/errors';
import { type ReportTable } from '../domain/report-table';
import { zodIssues } from './validate';

/**
 * A report type. Accounting, sales, inventory, tax, customer and campaign reports are provided by
 * their own modules and registered at composition time; reporting owns the registry, saved
 * filters, schedules and exports around them.
 */
export interface ReportDefinition<S extends z.ZodType = z.ZodType> {
  readonly id: string;
  readonly category: ReportCategory;
  readonly title: string;
  readonly description?: string | undefined;
  readonly parametersSchema: S;
  /** Needed on top of `report.view` (for example `ledger.view` for accounting reports). */
  readonly requiredPermission?: string | undefined;
  run(params: z.output<S>, ctx: ActorContext): AsyncResult<ReportTable>;
}

/** Typed helper: the `run` parameters are inferred from the schema. */
export function defineReport<S extends z.ZodType>(
  definition: ReportDefinition<S>,
): ReportDefinition<S> {
  return definition;
}

export class ReportRegistry {
  private readonly definitions = new Map<string, ReportDefinition>();

  /** Registering is open for extension: a new report never edits existing code. */
  register(definition: ReportDefinition): Result<void, DomainError> {
    if (!ReportIdSchema.safeParse(definition.id).success || definition.title.trim().length === 0) {
      return err(ReportingErrors.ReportDefinitionInvalid({ reportId: definition.id }));
    }
    if (this.definitions.has(definition.id)) {
      return err(ReportingErrors.ReportAlreadyRegistered({ reportId: definition.id }));
    }
    this.definitions.set(definition.id, definition);
    return ok();
  }

  get(id: string): Result<ReportDefinition, DomainError> {
    const definition = this.definitions.get(id);
    return definition === undefined
      ? err(ReportingErrors.ReportNotFound({ reportId: id }))
      : ok(definition);
  }

  /** Reports in category then title order. */
  list(category?: ReportCategory): readonly ReportDefinition[] {
    return [...this.definitions.values()]
      .filter((d) => category === undefined || d.category === category)
      .sort((a, b) => a.category.localeCompare(b.category) || a.title.localeCompare(b.title));
  }
}

/** The member may run the report: `report.view` is checked by callers, this adds its own key. */
export function canRun(definition: ReportDefinition, ctx: ActorContext): boolean {
  return (
    definition.requiredPermission === undefined || hasPermission(ctx, definition.requiredPermission)
  );
}

/** Parameters validated with the report's own schema. */
export function parseReportParams(
  definition: ReportDefinition,
  params: unknown,
): Result<unknown, DomainError> {
  const parsed = definition.parametersSchema.safeParse(params);
  return parsed.success
    ? ok(parsed.data)
    : err(
        ReportingErrors.ReportParamsInvalid({
          reportId: definition.id,
          issues: zodIssues(parsed.error),
        }),
      );
}

export function describeReport(definition: ReportDefinition): ReportDescriptorDto {
  return {
    id: definition.id,
    category: definition.category,
    title: definition.title,
    description: definition.description ?? null,
    parameters: z.toJSONSchema(definition.parametersSchema, {
      io: 'input',
      unrepresentable: 'any',
    }),
    requiredPermission: definition.requiredPermission ?? null,
  };
}
