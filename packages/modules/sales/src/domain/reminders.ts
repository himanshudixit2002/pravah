import { daysBetween, type IsoDate } from './dates';

export const REMINDER_KINDS = ['due_soon', 'overdue', 'final'] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];

export interface ReminderCadence {
  /** "Due in N days" goes out this many days before the due date. */
  readonly dueSoonDaysBefore: number;
  /** Overdue reminders on these days after the due date. */
  readonly overdueDaysAfter: readonly number[];
  /** The final notice, after which reminders stop. */
  readonly finalDaysAfter: number;
}

export const DEFAULT_REMINDER_CADENCE: ReminderCadence = {
  dueSoonDaysBefore: 3,
  overdueDaysAfter: [1, 7, 15],
  finalDaysAfter: 30,
};

export interface SentReminder {
  readonly kind: ReminderKind;
  readonly sentOn: IsoDate;
}

/**
 * Which reminder (if any) an unpaid invoice gets today. At most one per day; each checkpoint fires
 * once even when the job missed its exact day (it catches up on the next run); nothing after the
 * final notice. Pure, so the cadence is tested without a clock.
 */
export function reminderFor(input: {
  dueOn: IsoDate;
  today: IsoDate;
  sent: readonly SentReminder[];
  cadence?: ReminderCadence | undefined;
}): ReminderKind | null {
  const cadence = input.cadence ?? DEFAULT_REMINDER_CADENCE;
  if (input.sent.some((s) => s.sentOn === input.today)) return null;
  if (input.sent.some((s) => s.kind === 'final')) return null;
  const late = daysBetween(input.dueOn, input.today);
  if (late < 0) {
    const soon = -late <= cadence.dueSoonDaysBefore;
    return soon && !input.sent.some((s) => s.kind === 'due_soon') ? 'due_soon' : null;
  }
  if (late >= cadence.finalDaysAfter) return 'final';
  const reached = cadence.overdueDaysAfter.filter((d) => d <= late && d < cadence.finalDaysAfter);
  if (reached.length === 0) return null;
  const checkpoint = Math.max(...reached);
  const covered = input.sent.some(
    (s) => s.kind === 'overdue' && daysBetween(input.dueOn, s.sentOn) >= checkpoint,
  );
  return covered ? null : 'overdue';
}
