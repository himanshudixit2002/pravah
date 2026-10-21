import { DEFAULT_TIMEZONE } from '@pravah/kernel';

const ISO_DATE_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** 'YYYY-MM-DD' with a real calendar date behind it. */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function shiftDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The next calendar day, computed in UTC so the calendar never shifts. */
export function nextDay(isoDate: string): string {
  return shiftDays(isoDate, 1);
}

export function previousDay(isoDate: string): string {
  return shiftDays(isoDate, -1);
}

/** The calendar date an instant falls on for a business in `timeZone` (effective dates are local). */
export function toIsoDate(instant: Date, timeZone: string = DEFAULT_TIMEZONE): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** 'DD-MM-YYYY', the date format of the GSTN offline tool. */
export function toGstnDate(instant: Date, timeZone: string = DEFAULT_TIMEZONE): string {
  const [year, month, day] = toIsoDate(instant, timeZone).split('-');
  return `${day}-${month}-${year}`;
}
