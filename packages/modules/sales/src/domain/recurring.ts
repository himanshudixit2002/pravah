import {
  err,
  ok,
  type BranchId,
  type CustomerId,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { type CustomerSnapshot } from './customer-snapshot';
import { addDays, daysInMonth, isIsoDate, type IsoDate } from './dates';
import { type Discount } from './discount';
import { SalesErrors } from './errors';
import { type RecurringInvoiceId } from './ids';
import { LINE_LIMITS, type LineInput } from './line';

export const RECURRING_FREQUENCIES = ['weekly', 'monthly', 'quarterly', 'yearly'] as const;
export type RecurringFrequency = (typeof RECURRING_FREQUENCIES)[number];

export const RECURRING_STATUSES = ['active', 'paused', 'ended'] as const;
export type RecurringStatus = (typeof RECURRING_STATUSES)[number];

export interface RecurringSchedule {
  readonly frequency: RecurringFrequency;
  /** Every `interval` weeks / months / quarters / years (1-12). */
  readonly interval: number;
  readonly startOn: IsoDate;
  readonly endOn: IsoDate | null;
  readonly maxRuns: number | null;
}

/** What each run invoices; lines are re-priced at every run with the rates then in force. */
export interface RecurringTemplate {
  readonly branchId: BranchId | null;
  readonly customerId: CustomerId;
  readonly customer: CustomerSnapshot | null;
  readonly placeOfSupplyStateCode: string | null;
  readonly reverseCharge: boolean;
  readonly lines: readonly LineInput[];
  readonly billDiscount: Discount | null;
  readonly paymentTermsDays: number | null;
  readonly notes: string | null;
  readonly terms: string | null;
}

export interface RecurringInvoiceProps {
  readonly id: RecurringInvoiceId;
  readonly organizationId: OrganizationId;
  readonly name: string;
  readonly template: RecurringTemplate;
  readonly schedule: RecurringSchedule;
  readonly status: RecurringStatus;
  /** Issue each generated invoice at once; otherwise leave a draft for review. */
  readonly autoIssue: boolean;
  readonly nextRunOn: IsoDate | null;
  readonly runCount: number;
  readonly lastRunOn: IsoDate | null;
  readonly lastInvoiceId: string | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly createdBy: UserId | null;
}

const MONTHS: Readonly<Record<RecurringFrequency, number>> = {
  weekly: 0,
  monthly: 1,
  quarterly: 3,
  yearly: 12,
};

/**
 * The n-th occurrence (0 = the start date). Months are counted from the start, not chained, so a
 * schedule starting on the 31st invoices on the last day of shorter months and returns to the 31st
 * (Jan 31 → Feb 28 → Mar 31), never drifting earlier.
 */
export function occurrence(schedule: RecurringSchedule, n: number): IsoDate {
  if (schedule.frequency === 'weekly') return addDays(schedule.startOn, 7 * schedule.interval * n);
  const year = Number(schedule.startOn.slice(0, 4));
  const month = Number(schedule.startOn.slice(5, 7)) - 1;
  const day = Number(schedule.startOn.slice(8, 10));
  const total = month + MONTHS[schedule.frequency] * schedule.interval * n;
  const y = year + Math.floor(total / 12);
  const m = (total % 12) + 1;
  const d = Math.min(day, daysInMonth(y, m));
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** The occurrence after `runCount` runs, or null when the schedule has ended. */
export function nextRun(schedule: RecurringSchedule, runCount: number): IsoDate | null {
  if (schedule.maxRuns !== null && runCount >= schedule.maxRuns) return null;
  const date = occurrence(schedule, runCount);
  return schedule.endOn !== null && date > schedule.endOn ? null : date;
}

export function validateSchedule(schedule: RecurringSchedule): Result<RecurringSchedule, DomainError> {
  const bad = (reason: string) => err(SalesErrors.ScheduleInvalid({ reason }));
  if (!Number.isInteger(schedule.interval) || schedule.interval < 1 || schedule.interval > 12) {
    return bad('interval must be 1-12');
  }
  if (!isIsoDate(schedule.startOn)) return bad('startOn must be a date');
  if (schedule.endOn !== null && (!isIsoDate(schedule.endOn) || schedule.endOn < schedule.startOn)) {
    return bad('endOn must be on or after startOn');
  }
  if (schedule.maxRuns !== null && (!Number.isInteger(schedule.maxRuns) || schedule.maxRuns < 1)) {
    return bad('maxRuns must be at least 1');
  }
  return ok(schedule);
}

export type NewRecurringInvoice = Pick<
  RecurringInvoiceProps,
  'id' | 'organizationId' | 'name' | 'template' | 'schedule' | 'autoIssue' | 'createdBy'
> & { readonly now: Date };

/** A schedule that raises invoices for a customer (rent, subscriptions, retainers). */
export class RecurringInvoice {
  private constructor(private props: RecurringInvoiceProps) {}

  static create(input: NewRecurringInvoice): Result<RecurringInvoice, DomainError> {
    const schedule = validateSchedule(input.schedule);
    if (!schedule.ok) return schedule;
    const name = input.name.trim();
    if (name.length === 0 || name.length > 120) return err(SalesErrors.ScheduleInvalid({ reason: 'name' }));
    const lines = input.template.lines.length;
    if (lines === 0) return err(SalesErrors.InvoiceEmpty());
    if (lines > LINE_LIMITS.maxLines) return err(SalesErrors.LineInvalid({ reason: 'too many lines' }));
    const { now, ...rest } = input;
    return ok(
      new RecurringInvoice({
        ...rest,
        name,
        status: 'active',
        nextRunOn: nextRun(schedule.value, 0),
        runCount: 0,
        lastRunOn: null,
        lastInvoiceId: null,
        version: 1,
        createdAt: now,
        updatedAt: now,
      }),
    );
  }

  static rehydrate(props: RecurringInvoiceProps): RecurringInvoice {
    return new RecurringInvoice({ ...props });
  }

  get id(): RecurringInvoiceId {
    return this.props.id;
  }

  snapshot(): RecurringInvoiceProps {
    return { ...this.props };
  }

  isDue(today: IsoDate): boolean {
    return this.props.status === 'active' && this.props.nextRunOn !== null && this.props.nextRunOn <= today;
  }

  /** Records the run for `runOn` and moves to the next occurrence (ending the schedule if none). */
  recordRun(runOn: IsoDate, invoiceId: string, now: Date): Result<void, DomainError> {
    if (this.props.nextRunOn !== runOn) {
      return err(SalesErrors.ScheduleInvalid({ reason: 'run date is not the next occurrence', runOn }));
    }
    const runCount = this.props.runCount + 1;
    const next = nextRun(this.props.schedule, runCount);
    this.props = {
      ...this.props,
      runCount,
      lastRunOn: runOn,
      lastInvoiceId: invoiceId,
      nextRunOn: next,
      status: next === null ? 'ended' : this.props.status,
      updatedAt: now,
    };
    return ok();
  }

  pause(now: Date): Result<void, DomainError> {
    if (this.props.status !== 'active') return err(SalesErrors.ScheduleInvalid({ reason: 'not active' }));
    this.props = { ...this.props, status: 'paused', updatedAt: now };
    return ok();
  }

  /** Resumes without back-filling: occurrences missed while paused are skipped. */
  resume(today: IsoDate, now: Date): Result<void, DomainError> {
    if (this.props.status !== 'paused') return err(SalesErrors.ScheduleInvalid({ reason: 'not paused' }));
    let runCount = this.props.runCount;
    let next = nextRun(this.props.schedule, runCount);
    while (next !== null && next < today) {
      runCount += 1;
      next = nextRun(this.props.schedule, runCount);
    }
    this.props = {
      ...this.props,
      nextRunOn: next,
      runCount,
      status: next === null ? 'ended' : 'active',
      updatedAt: now,
    };
    return ok();
  }
}
