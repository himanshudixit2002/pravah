import { err, ok, type BranchId, type OrganizationId, type Result } from '@pravah/kernel';
import {
  addDays,
  addMonths,
  compareIsoDates,
  daysInMonth,
  isoDateFromParts,
  partsOf,
  type IsoDate,
} from './dates';
import { AccountingErrors } from './errors';
import { type RecurringJournalId } from './ids';
import { type JournalLineInput } from './journal-line';

export const SCHEDULE_FREQUENCIES = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] as const;
export type ScheduleFrequency = (typeof SCHEDULE_FREQUENCIES)[number];

/** The RRULE subset we support: `FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=1`. */
export interface Schedule {
  readonly frequency: ScheduleFrequency;
  readonly interval: number;
  /** 1-31 for MONTHLY and YEARLY; days past the month's length clamp to its last day. */
  readonly byMonthDay: number | null;
}

export function parseSchedule(text: string): Result<Schedule> {
  const parts = new Map<string, string>();
  for (const piece of text.trim().split(';')) {
    if (piece === '') continue;
    const [key, value] = piece.split('=');
    if (key === undefined || value === undefined || value === '')
      return err(AccountingErrors.ScheduleInvalid({ schedule: text }));
    parts.set(key.toUpperCase(), value.toUpperCase());
  }
  const frequency = parts.get('FREQ');
  if (!frequency || !(SCHEDULE_FREQUENCIES as readonly string[]).includes(frequency))
    return err(AccountingErrors.ScheduleInvalid({ schedule: text, field: 'FREQ' }));
  const interval = Number(parts.get('INTERVAL') ?? '1');
  if (!Number.isInteger(interval) || interval < 1 || interval > 60)
    return err(AccountingErrors.ScheduleInvalid({ schedule: text, field: 'INTERVAL' }));
  const rawDay = parts.get('BYMONTHDAY');
  const byMonthDay = rawDay === undefined ? null : Number(rawDay);
  if (byMonthDay !== null && (!Number.isInteger(byMonthDay) || byMonthDay < 1 || byMonthDay > 31))
    return err(AccountingErrors.ScheduleInvalid({ schedule: text, field: 'BYMONTHDAY' }));
  for (const key of parts.keys()) {
    if (key !== 'FREQ' && key !== 'INTERVAL' && key !== 'BYMONTHDAY')
      return err(AccountingErrors.ScheduleInvalid({ schedule: text, field: key }));
  }
  return ok({ frequency: frequency as ScheduleFrequency, interval, byMonthDay });
}

export function formatSchedule(schedule: Schedule): string {
  const day = schedule.byMonthDay === null ? '' : `;BYMONTHDAY=${schedule.byMonthDay}`;
  return `FREQ=${schedule.frequency};INTERVAL=${schedule.interval}${day}`;
}

function clampDay(date: IsoDate, day: number | null): IsoDate {
  if (day === null) return date;
  const { year, month } = partsOf(date);
  return isoDateFromParts(year, month, Math.min(day, daysInMonth(year, month)));
}

/** The first occurrence strictly after `after`, counting from `anchor` (the template's start date). */
export function nextOccurrence(schedule: Schedule, anchor: IsoDate, after: IsoDate): IsoDate {
  let candidate = clampDay(anchor, schedule.byMonthDay);
  // Monthly and yearly schedules keep the anchor's day-of-month; clamping handles short months.
  const { day: anchorDay } = partsOf(anchor);
  const day = schedule.byMonthDay ?? anchorDay;
  let steps = 0;
  while (compareIsoDates(candidate, after) <= 0) {
    steps += 1;
    switch (schedule.frequency) {
      case 'DAILY':
        candidate = addDays(anchor, steps * schedule.interval);
        break;
      case 'WEEKLY':
        candidate = addDays(anchor, steps * 7 * schedule.interval);
        break;
      case 'MONTHLY':
        candidate = clampDay(addMonths(anchor, steps * schedule.interval), day);
        break;
      case 'YEARLY':
        candidate = clampDay(addMonths(anchor, steps * 12 * schedule.interval), day);
        break;
    }
  }
  return candidate;
}

export interface RecurringJournalTemplate {
  readonly narration: string;
  readonly branchId: BranchId | null;
  readonly currency: string;
  readonly lines: readonly JournalLineInput[];
}

export interface RecurringJournal {
  readonly id: RecurringJournalId;
  readonly organizationId: OrganizationId;
  readonly name: string;
  readonly template: RecurringJournalTemplate;
  readonly schedule: Schedule;
  readonly startDate: IsoDate;
  readonly nextRunAt: IsoDate;
  readonly lastRunAt: IsoDate | null;
  readonly isActive: boolean;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Source id of one run, so re-running a day never posts twice. */
export function recurringRunSourceId(id: RecurringJournalId, runDate: IsoDate): string {
  return `${id}:${runDate}`;
}

/** Advances the template after a run on `runDate`. */
export function advanceRecurring(
  recurring: RecurringJournal,
  runDate: IsoDate,
  at: Date,
): RecurringJournal {
  return {
    ...recurring,
    lastRunAt: runDate,
    nextRunAt: nextOccurrence(recurring.schedule, recurring.startDate, runDate),
    updatedAt: at,
    version: recurring.version + 1,
  };
}
