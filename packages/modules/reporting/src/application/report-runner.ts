import {
  CommonErrors,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type DomainError,
  type Result,
} from '@pravah/kernel';
import { ReportingErrors } from '../domain/errors';
import { type ReportRenderer } from '../domain/ports';
import { type ReportTable } from '../domain/report-table';
import { type ReportFormat } from '../domain/schedule';
import {
  canRun,
  parseReportParams,
  type ReportDefinition,
  type ReportRegistry,
} from './report-registry';

export interface ReportRun {
  readonly definition: ReportDefinition;
  readonly table: ReportTable;
}

/**
 * The definition, if the member may run it, with its parameters already validated. Running is
 * separate so callers can record a job before the (possibly slow) report runs.
 */
export function prepareReport(
  registry: ReportRegistry,
  reportId: string,
  rawParams: unknown,
  ctx: ActorContext,
): Result<{ readonly definition: ReportDefinition; readonly params: unknown }, DomainError> {
  const definition = registry.get(reportId);
  if (!definition.ok) return definition;
  if (!canRun(definition.value, ctx)) {
    return err(CommonErrors.Forbidden({ permission: definition.value.requiredPermission ?? null }));
  }
  const params = parseReportParams(definition.value, rawParams);
  if (!params.ok) return params;
  return ok({ definition: definition.value, params: params.value });
}

/** Runs a report; a provider that throws is reported as `REPORT_FAILED`, never as a crash. */
export async function runPrepared(
  definition: ReportDefinition,
  params: unknown,
  ctx: ActorContext,
): AsyncResult<ReportRun> {
  try {
    const table = await definition.run(params, ctx);
    return table.ok ? ok({ definition, table: table.value }) : table;
  } catch (cause) {
    ctx.logger.error('report provider threw', {
      reportId: definition.id,
      message: cause instanceof Error ? cause.message : String(cause),
    });
    return err(ReportingErrors.ReportFailed({ reportId: definition.id }));
  }
}

export async function runReport(
  registry: ReportRegistry,
  reportId: string,
  rawParams: unknown,
  ctx: ActorContext,
): AsyncResult<ReportRun> {
  const prepared = prepareReport(registry, reportId, rawParams, ctx);
  if (!prepared.ok) return prepared;
  return runPrepared(prepared.value.definition, prepared.value.params, ctx);
}

export function rendererFor(
  renderers: readonly ReportRenderer[],
  format: ReportFormat,
): Result<ReportRenderer, DomainError> {
  const renderer = renderers.find((candidate) => candidate.format === format);
  return renderer === undefined
    ? err(ReportingErrors.ExportFormatUnavailable({ format }))
    : ok(renderer);
}

/** `daily-sales-summary-2026-10-26.csv`: readable and safe in every file system. */
export function exportFileName(reportId: string, at: Date, extension: string): string {
  const slug = reportId.replace(/[^a-z0-9]+/g, '-');
  return `${slug}-${at.toISOString().slice(0, 10)}.${extension}`;
}
