import { dayOfPickerDate, startOfDayIn } from '@/features/catalog/collections/zoned-date';

/** A picked calendar day as the instant it starts in the organization's zone (document dates). */
export function documentDate(date: Date, timeZone: string): string {
  return startOfDayIn(dayOfPickerDate(date), timeZone);
}

/** A picked calendar day as `YYYY-MM-DD` (schedules). */
export function isoDay(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
