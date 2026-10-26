import {
  Email,
  err,
  ok,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { ReportingErrors } from './errors';
import { type ReportScheduleId } from './ids';
import {
  addDays,
  dayOfMonth,
  daysInMonth,
  isValidTimeZone,
  monthOf,
  toLocalDate,
  weekdayOf,
  yearOf,
  zonedInstant,
  type LocalDate,
} from './local-date';

export const REPORT_CADENCES = ['daily', 'weekly', 'monthly'] as const;
export type ReportCadence = (typeof REPORT_CADENCES)[number];

export const REPORT_FORMATS = ['csv', 'xlsx', 'pdf'] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];

/** When a scheduled report runs, in the organization's wall-clock time. */
export interface ScheduleTiming {
  readonly cadence: ReportCadence;
  readonly hour: number;
  readonly minute: number;
  /** Weekly only: 0 = Sunday ... 6 = Saturday. */
  readonly dayOfWeek: number | null;
  /** Monthly only: 1-31; shorter months run on their last day. */
  readonly dayOfMonth: number | null;
  readonly timeZone: string;
}

function invalid(reason: string): DomainError {
  return ReportingErrors.ScheduleInvalid({ reason });
}

function inRange(value: number | null, min: number, max: number): boolean {
  return value !== null && Number.isInteger(value) && value >= min && value <= max;
}

export function validateTiming(timing: ScheduleTiming): Result<ScheduleTiming, DomainError> {
  if (!inRange(timing.hour, 0, 23) || !inRange(timing.minute, 0, 59)) return err(invalid('time'));
  if (!isValidTimeZone(timing.timeZone)) return err(invalid('time_zone'));
  switch (timing.cadence) {
    case 'daily':
      return ok({ ...timing, dayOfWeek: null, dayOfMonth: null });
    case 'weekly':
      return inRange(timing.dayOfWeek, 0, 6)
        ? ok({ ...timing, dayOfMonth: null })
        : err(invalid('day_of_week'));
    case 'monthly':
      return inRange(timing.dayOfMonth, 1, 31)
        ? ok({ ...timing, dayOfWeek: null })
        : err(invalid('day_of_month'));
  }
}

function runsOn(timing: ScheduleTiming, day: LocalDate): boolean {
  switch (timing.cadence) {
    case 'daily':
      return true;
    case 'weekly':
      return weekdayOf(day) === timing.dayOfWeek;
    case 'monthly': {
      const target = Math.min(timing.dayOfMonth ?? 1, daysInMonth(yearOf(day), monthOf(day)));
      return dayOfMonth(day) === target;
    }
  }
}

/** The first run strictly after `after`. A monthly schedule finds one within two months. */
export function nextRunAt(timing: ScheduleTiming, after: Date): Date {
  const start = toLocalDate(after, timing.timeZone);
  for (let offset = 0; offset <= 62; offset += 1) {
    const day = addDays(start, offset);
    if (!runsOn(timing, day)) continue;
    const at = zonedInstant(day, timing.hour, timing.minute, timing.timeZone);
    if (at.getTime() > after.getTime()) return at;
  }
  throw new RangeError('no run within 62 days: the timing was not validated');
}

export const MAX_RECIPIENTS = 20;

/** 1-20 distinct, valid, lower-cased email addresses. */
export function normalizeRecipients(
  raw: readonly string[],
): Result<readonly string[], DomainError> {
  const out: string[] = [];
  for (const entry of raw) {
    const email = Email.create(entry);
    if (!email.ok) return err(ReportingErrors.RecipientsInvalid({ recipient: entry }));
    if (!out.includes(email.value.value)) out.push(email.value.value);
  }
  if (out.length === 0 || out.length > MAX_RECIPIENTS) {
    return err(ReportingErrors.RecipientsInvalid({ count: out.length }));
  }
  return ok(out);
}

export const RUN_STATUSES = ['succeeded', 'failed'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export interface ReportScheduleProps {
  readonly id: ReportScheduleId;
  readonly organizationId: OrganizationId;
  readonly reportId: string;
  readonly name: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly format: ReportFormat;
  readonly timing: ScheduleTiming;
  readonly recipients: readonly string[];
  readonly nextRunAt: Date;
  readonly lastRunAt: Date | null;
  readonly lastStatus: RunStatus | null;
  readonly lastError: string | null;
  readonly isActive: boolean;
  readonly createdBy: UserId;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface NewReportSchedule {
  readonly id: ReportScheduleId;
  readonly organizationId: OrganizationId;
  readonly reportId: string;
  readonly name: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly format: ReportFormat;
  readonly timing: ScheduleTiming;
  readonly recipients: readonly string[];
  readonly createdBy: UserId;
  readonly now: Date;
}

export const SCHEDULE_NAME_MAX = 80;

/** Scheduled email delivery of one report with fixed parameters. */
export class ReportSchedule {
  private constructor(readonly props: ReportScheduleProps) {}

  static create(input: NewReportSchedule): Result<ReportSchedule, DomainError> {
    const name = input.name.trim();
    if (name.length === 0 || name.length > SCHEDULE_NAME_MAX) return err(invalid('name'));
    const timing = validateTiming(input.timing);
    if (!timing.ok) return timing;
    const recipients = normalizeRecipients(input.recipients);
    if (!recipients.ok) return recipients;
    return ok(
      new ReportSchedule({
        id: input.id,
        organizationId: input.organizationId,
        reportId: input.reportId,
        name,
        params: input.params,
        format: input.format,
        timing: timing.value,
        recipients: recipients.value,
        nextRunAt: nextRunAt(timing.value, input.now),
        lastRunAt: null,
        lastStatus: null,
        lastError: null,
        isActive: true,
        createdBy: input.createdBy,
        version: 1,
        createdAt: input.now,
        updatedAt: input.now,
      }),
    );
  }

  static rehydrate(props: ReportScheduleProps): ReportSchedule {
    return new ReportSchedule(props);
  }

  isDue(now: Date): boolean {
    return this.props.isActive && this.props.nextRunAt.getTime() <= now.getTime();
  }

  /** Records a run and moves to the next slot after it, so a missed slot is not run twice. */
  recordRun(at: Date, status: RunStatus, error: string | null): ReportSchedule {
    return new ReportSchedule({
      ...this.props,
      lastRunAt: at,
      lastStatus: status,
      lastError: status === 'failed' ? error : null,
      nextRunAt: nextRunAt(this.props.timing, at),
      updatedAt: at,
    });
  }

  /** Pausing keeps the slot; resuming starts from the next slot after now (no catch-up burst). */
  setActive(active: boolean, now: Date): ReportSchedule {
    return new ReportSchedule({
      ...this.props,
      isActive: active,
      nextRunAt: active ? nextRunAt(this.props.timing, now) : this.props.nextRunAt,
      updatedAt: now,
    });
  }
}
