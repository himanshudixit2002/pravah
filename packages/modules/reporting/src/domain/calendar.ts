import { DEFAULT_TIMEZONE, type Clock } from '@pravah/kernel';
import { toLocalDate, type LocalDate } from './local-date';

/**
 * How reporting reads time and money: the timezone that decides which day a sale belongs to, the
 * fiscal year start for year-to-date, and the currency KPIs are shown in. One calendar per
 * deployment today (India: Asia/Kolkata, April, INR); organization-specific calendars slot in by
 * giving each organization its own instance.
 */
export interface ReportingCalendar {
  readonly timeZone: string;
  readonly fiscalYearStartMonth: number;
  readonly currency: string;
}

export const DEFAULT_CALENDAR: ReportingCalendar = {
  timeZone: DEFAULT_TIMEZONE,
  fiscalYearStartMonth: 4,
  currency: 'INR',
};

export function todayIn(calendar: ReportingCalendar, clock: Clock): LocalDate {
  return toLocalDate(clock.now(), calendar.timeZone);
}

/** The local day of an ISO instant from an event payload. */
export function dayOf(calendar: ReportingCalendar, isoInstant: string | Date): LocalDate {
  return toLocalDate(
    typeof isoInstant === 'string' ? new Date(isoInstant) : isoInstant,
    calendar.timeZone,
  );
}
