/**
 * Calendar dates (`YYYY-MM-DD`) for the finance screens: report ranges, fiscal years, GST months.
 * Accounting periods are calendar concepts, so these never go through instants or the browser's
 * time zone; "today" is computed once on the server in the organization's zone and passed down.
 */
export type IsoDate = string;

export interface DateRange {
  readonly from: IsoDate;
  readonly to: IsoDate;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_KEY = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function isIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== 'string') return false;
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

export function isMonthKey(value: unknown): value is string {
  return typeof value === 'string' && MONTH_KEY.test(value);
}

const pad = (n: number, width = 2) => n.toString().padStart(width, '0');

export function fromParts(year: number, month: number, day: number): IsoDate {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

export function partsOf(date: IsoDate): { year: number; month: number; day: number } {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  return { year, month, day };
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The calendar date of an instant in a time zone (India by default). */
export function todayIn(now: Date, timeZone = 'Asia/Kolkata'): IsoDate {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return fromParts(get('year'), get('month'), get('day'));
}

export function addDays(date: IsoDate, days: number): IsoDate {
  const { year, month, day } = partsOf(date);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return fromParts(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate());
}

/** Same day `months` later, clamped to the month's last day (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(date: IsoDate, months: number): IsoDate {
  const { year, month, day } = partsOf(date);
  const index = year * 12 + (month - 1) + months;
  const nextYear = Math.floor(index / 12);
  const nextMonth = (index % 12) + 1;
  return fromParts(nextYear, nextMonth, Math.min(day, daysInMonth(nextYear, nextMonth)));
}

export function startOfMonth(date: IsoDate): IsoDate {
  const { year, month } = partsOf(date);
  return fromParts(year, month, 1);
}

export function endOfMonth(date: IsoDate): IsoDate {
  const { year, month } = partsOf(date);
  return fromParts(year, month, daysInMonth(year, month));
}

/** Whole days from `a` to `b` (negative when `b` is earlier). */
export function daysBetween(a: IsoDate, b: IsoDate): number {
  const toUtc = (date: IsoDate) => {
    const { year, month, day } = partsOf(date);
    return Date.UTC(year, month - 1, day);
  };
  return Math.round((toUtc(b) - toUtc(a)) / 86_400_000);
}

/** `YYYY-MM` of a date. */
export function monthKeyOf(date: IsoDate): string {
  return date.slice(0, 7);
}

export function monthRange(monthKey: string): DateRange {
  const from = `${monthKey}-01`;
  return { from, to: endOfMonth(from) };
}

/** The fiscal year containing `date` when years start in `startMonth` (4 = April in India). */
export function fiscalYearOf(date: IsoDate, startMonth: number): DateRange {
  const { year, month } = partsOf(date);
  const startYear = month >= startMonth ? year : year - 1;
  const from = fromParts(startYear, startMonth, 1);
  return { from, to: addDays(addMonths(from, 12), -1) };
}

/** The fiscal quarter containing `date` (quarters count from the fiscal year's first month). */
export function fiscalQuarterOf(date: IsoDate, startMonth: number): DateRange {
  const year = fiscalYearOf(date, startMonth);
  const monthsIn =
    (partsOf(date).year - partsOf(year.from).year) * 12 +
    partsOf(date).month -
    partsOf(year.from).month;
  const from = addMonths(year.from, Math.floor(monthsIn / 3) * 3);
  return { from, to: addDays(addMonths(from, 3), -1) };
}

/** The range of the same length that ends the day before `range` starts. */
export function previousRange(range: DateRange): DateRange {
  const length = daysBetween(range.from, range.to);
  const to = addDays(range.from, -1);
  // Whole calendar months compare with the previous whole months, not a day count.
  if (range.from === startOfMonth(range.from) && range.to === endOfMonth(range.to)) {
    const months =
      (partsOf(range.to).year - partsOf(range.from).year) * 12 +
      partsOf(range.to).month -
      partsOf(range.from).month +
      1;
    return { from: addMonths(range.from, -months), to };
  }
  return { from: addDays(to, -length), to };
}

/** The same dates one year earlier. */
export function sameRangeLastYear(range: DateRange): DateRange {
  return { from: addMonths(range.from, -12), to: addMonths(range.to, -12) };
}

export const RANGE_PRESETS = [
  'thisMonth',
  'lastMonth',
  'thisQuarter',
  'thisFiscalYear',
  'lastFiscalYear',
] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];

export function presetRange(preset: RangePreset, today: IsoDate, startMonth: number): DateRange {
  switch (preset) {
    case 'thisMonth':
      return { from: startOfMonth(today), to: endOfMonth(today) };
    case 'lastMonth': {
      const last = addMonths(startOfMonth(today), -1);
      return { from: last, to: endOfMonth(last) };
    }
    case 'thisQuarter':
      return fiscalQuarterOf(today, startMonth);
    case 'thisFiscalYear':
      return fiscalYearOf(today, startMonth);
    case 'lastFiscalYear':
      return fiscalYearOf(addMonths(fiscalYearOf(today, startMonth).from, -1), startMonth);
  }
}

/** The preset a range corresponds to, if any (to highlight it in the picker). */
export function presetOf(range: DateRange, today: IsoDate, startMonth: number): RangePreset | null {
  return (
    RANGE_PRESETS.find((preset) => {
      const candidate = presetRange(preset, today, startMonth);
      return candidate.from === range.from && candidate.to === range.to;
    }) ?? null
  );
}

/** Reads `from`/`to` search params, falling back to `fallback` when absent, invalid or reversed. */
export function readRange(
  params: { readonly from?: string | undefined; readonly to?: string | undefined },
  fallback: DateRange,
): DateRange {
  const from = isIsoDate(params.from) ? params.from : fallback.from;
  const to = isIsoDate(params.to) ? params.to : fallback.to;
  return from <= to ? { from, to } : fallback;
}

/** The last `count` months up to and including `monthKey`, newest first. */
export function recentMonths(monthKey: string, count: number): string[] {
  const months: string[] = [];
  let cursor = `${monthKey}-01`;
  for (let index = 0; index < count; index += 1) {
    months.push(monthKeyOf(cursor));
    cursor = addMonths(cursor, -1);
  }
  return months;
}
