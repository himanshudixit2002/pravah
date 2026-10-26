import { CommonErrors, err, ok, type DomainError, type Result } from '@pravah/kernel';
import { type z } from 'zod';
import { type ReportingCalendar } from '../domain/calendar';
import { ReportingErrors } from '../domain/errors';
import { type LocalDate } from '../domain/local-date';
import { dayRange, resolvePeriod, type DayRange, type Period } from '../domain/period';

/** Zod issues as `{ path, message }` pairs for the UI. */
export function zodIssues(error: z.ZodError): { path: string; message: string }[] {
  return error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
}

/**
 * Use cases re-validate their input with the contract schema: server actions already did, but
 * mobile RPC paths and other modules call use cases directly.
 */
export function parseInput<S extends z.ZodType>(
  schema: S,
  input: unknown,
): Result<z.output<S>, DomainError> {
  const parsed = schema.safeParse(input);
  return parsed.success
    ? ok(parsed.data)
    : err(CommonErrors.ValidationFailed({ issues: zodIssues(parsed.error) }));
}

export interface RangeInput {
  readonly period?: Period | undefined;
  readonly from?: LocalDate | undefined;
  readonly to?: LocalDate | undefined;
}

/** An explicit range when both ends are given, else the period's current span (default 30 days). */
export function resolveRange(
  input: RangeInput,
  today: LocalDate,
  calendar: ReportingCalendar,
  fallback: Period = '30d',
): Result<DayRange, DomainError> {
  if (input.from !== undefined && input.to !== undefined) {
    return dayRange(input.from, input.to);
  }
  if (input.from !== undefined || input.to !== undefined) {
    return err(ReportingErrors.RangeInvalid({ reason: 'give both from and to' }));
  }
  return ok(resolvePeriod(input.period ?? fallback, today, calendar.fiscalYearStartMonth).current);
}
