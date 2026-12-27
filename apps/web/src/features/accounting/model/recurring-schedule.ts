import { z } from 'zod';

/**
 * The recurrence picker of recurring journals, written as the RRULE subset accounting accepts:
 * `FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=1`. A day of month applies to monthly and yearly runs.
 */
export const FREQUENCIES = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] as const;
export type Frequency = (typeof FREQUENCIES)[number];

export const ScheduleFormSchema = z.object({
  frequency: z.enum(FREQUENCIES),
  interval: z.number().int().min(1).max(60),
  dayOfMonth: z.number().int().min(1).max(31).nullable(),
});
export type ScheduleFormValues = z.infer<typeof ScheduleFormSchema>;

export function usesDayOfMonth(frequency: Frequency): boolean {
  return frequency === 'MONTHLY' || frequency === 'YEARLY';
}

export function toRrule(schedule: ScheduleFormValues): string {
  const day =
    usesDayOfMonth(schedule.frequency) && schedule.dayOfMonth !== null
      ? `;BYMONTHDAY=${schedule.dayOfMonth}`
      : '';
  return `FREQ=${schedule.frequency};INTERVAL=${schedule.interval}${day}`;
}

/** Reads the subset back for display; null for anything else. */
export function parseRrule(rule: string): ScheduleFormValues | null {
  const parts = new Map(
    rule
      .split(';')
      .filter((piece) => piece.includes('='))
      .map((piece) => {
        const [key = '', value = ''] = piece.split('=');
        return [key.toUpperCase(), value.toUpperCase()] as const;
      }),
  );
  const parsed = ScheduleFormSchema.safeParse({
    frequency: parts.get('FREQ'),
    interval: Number(parts.get('INTERVAL') ?? '1'),
    dayOfMonth: parts.has('BYMONTHDAY') ? Number(parts.get('BYMONTHDAY')) : null,
  });
  return parsed.success ? parsed.data : null;
}
