import { type OpeningHours, type TimeRange } from '@pravah/organizations';

/** Monday first, as Indian shops plan their week. Matches the organizations weekday keys. */
export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/** At most four slots a day (the organizations contract's limit), e.g. a lunch break. */
export const MAX_RANGES_PER_DAY = 4;

export interface DayHours {
  readonly open: boolean;
  readonly ranges: readonly TimeRange[];
}

export type WeeklyHours = Readonly<Record<Weekday, DayHours>>;

const DEFAULT_RANGE: TimeRange = { open: '09:00', close: '21:00' };

function week(day: (weekday: Weekday) => DayHours): WeeklyHours {
  return {
    mon: day('mon'),
    tue: day('tue'),
    wed: day('wed'),
    thu: day('thu'),
    fri: day('fri'),
    sat: day('sat'),
    sun: day('sun'),
  };
}

/** Quick fills: open every day 9 to 9, or Monday to Saturday 10 to 7. */
export const HOURS_PRESETS = {
  daily: week(() => ({ open: true, ranges: [{ open: '09:00', close: '21:00' }] })),
  weekdays: week((day) => ({
    open: day !== 'sun',
    ranges: [{ open: '10:00', close: '19:00' }],
  })),
} as const;

/** The editor's model of stored hours: a closed day keeps a default slot to reopen with. */
export function toWeeklyHours(hours: OpeningHours): WeeklyHours {
  return week((day) => {
    const ranges = hours.weekly[day] ?? [];
    return ranges.length > 0 ? { open: true, ranges } : { open: false, ranges: [DEFAULT_RANGE] };
  });
}

/** The stored shape with plain arrays (what `UpdateBranch` accepts; also an `OpeningHours`). */
export interface StoredOpeningHours {
  weekly: Partial<Record<Weekday, { open: string; close: string }[]>>;
  holidays: string[];
}

/** What the branch stores: only open days, with their slots; holidays are kept as they were. */
export function toOpeningHours(
  weekly: WeeklyHours,
  holidays: readonly string[],
): StoredOpeningHours {
  const stored: StoredOpeningHours['weekly'] = {};
  for (const day of WEEKDAYS) {
    if (weekly[day].open && weekly[day].ranges.length > 0) {
      stored[day] = weekly[day].ranges.map((range) => ({ open: range.open, close: range.close }));
    }
  }
  return { weekly: stored, holidays: [...holidays] };
}

export function copyMondayToAll(weekly: WeeklyHours): WeeklyHours {
  return week(() => weekly.mon);
}

/** Opening must come before closing on the same day (overnight slots are not stored). */
export function isValidRange(range: TimeRange): boolean {
  return (
    /^\d{2}:\d{2}$/.test(range.open) &&
    /^\d{2}:\d{2}$/.test(range.close) &&
    range.open < range.close
  );
}
