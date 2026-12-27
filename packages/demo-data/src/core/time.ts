/**
 * Calendar helpers in India Standard Time (UTC+05:30, no daylight saving), which every demo
 * business uses. The demo world is anchored at one instant (the seed run, or a fixed date in tests)
 * and every date is an offset from the IST day that contains it.
 */
export const IST_OFFSET_MINUTES = 330;
export const MINUTE_MS = 60_000;
export const DAY_MS = 86_400_000;
const IST_OFFSET_MS = IST_OFFSET_MINUTES * MINUTE_MS;

/** Midnight IST of the day containing `instant`, as a UTC instant. */
export function istDayStart(instant: Date): Date {
  const shifted = instant.getTime() + IST_OFFSET_MS;
  return new Date(shifted - (((shifted % DAY_MS) + DAY_MS) % DAY_MS) - IST_OFFSET_MS);
}

/** `dayOffset` days after the IST day containing `anchor`, at `hour:minute` IST. */
export function istAt(anchor: Date, dayOffset: number, hour = 0, minute = 0): Date {
  if (!Number.isInteger(dayOffset) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    throw new RangeError(`invalid IST time: day ${dayOffset} ${hour}:${minute}`);
  }
  return new Date(
    istDayStart(anchor).getTime() + dayOffset * DAY_MS + (hour * 60 + minute) * MINUTE_MS,
  );
}

/** The IST calendar date of an instant, `YYYY-MM-DD`. */
export function istDate(instant: Date): string {
  return new Date(instant.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** `dayOffset` days after the IST day containing `anchor`, as `YYYY-MM-DD`. */
export function istDateOffset(anchor: Date, dayOffset: number): string {
  return istDate(istAt(anchor, dayOffset, 12));
}

/** Whole IST calendar days from `from` to `to` (negative when `to` is earlier). */
export function istDaysBetween(from: Date, to: Date): number {
  return Math.round((istDayStart(to).getTime() - istDayStart(from).getTime()) / DAY_MS);
}

/** `DD/MM/YYYY`, the date format Indian bank statement exports use. */
export function indianDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-');
  if (year === undefined || month === undefined || day === undefined) {
    throw new RangeError(`not an ISO date: ${isoDate}`);
  }
  return `${day}/${month}/${year}`;
}

/** First day of the Indian fiscal year (1 April) that contains the IST date of `instant`. */
export function fiscalYearStart(instant: Date): string {
  const [yearText, monthText] = istDate(instant).split('-');
  const year = Number(yearText);
  const month = Number(monthText);
  return `${month >= 4 ? year : year - 1}-04-01`;
}

/** `YYYY-MM` month keys from the month of `fromIsoDate` to the month of `toIsoDate`, inclusive. */
export function monthKeysBetween(fromIsoDate: string, toIsoDate: string): string[] {
  const keys: string[] = [];
  let year = Number(fromIsoDate.slice(0, 4));
  let month = Number(fromIsoDate.slice(5, 7));
  const endYear = Number(toIsoDate.slice(0, 4));
  const endMonth = Number(toIsoDate.slice(5, 7));
  while (year < endYear || (year === endYear && month <= endMonth)) {
    keys.push(`${year}-${String(month).padStart(2, '0')}`);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return keys;
}
