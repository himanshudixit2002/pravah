import { DEFAULT_TIMEZONE } from '@pravah/kernel';
import { describe, type Description } from '../rules/types';
import { isValidTimezone, localMinuteOfDay, localParts, parseTimeOfDay } from '../time';

export interface ActiveHours {
  readonly from: string;
  readonly to: string;
}

/**
 * When a campaign runs: a half-open window `[startsAt, endsAt)` plus optional active weekdays and hours,
 * all read in the campaign's timezone (IST by default).
 */
export interface CampaignSchedule {
  readonly startsAt: Date;
  readonly endsAt: Date | null;
  readonly timezone: string;
  /** ISO weekdays (1 = Monday); empty means every day. */
  readonly activeDays: readonly number[];
  /** Local `[from, to)`; `from > to` wraps past midnight; null means all day. */
  readonly activeHours: ActiveHours | null;
}

export function defaultSchedule(startsAt: Date): CampaignSchedule {
  return { startsAt, endsAt: null, timezone: DEFAULT_TIMEZONE, activeDays: [], activeHours: null };
}

export function validateSchedule(schedule: CampaignSchedule): readonly string[] {
  const issues: string[] = [];
  if (Number.isNaN(schedule.startsAt.getTime())) issues.push('schedule.startsAt is not a date');
  if (schedule.endsAt !== null) {
    if (Number.isNaN(schedule.endsAt.getTime())) issues.push('schedule.endsAt is not a date');
    else if (schedule.endsAt.getTime() <= schedule.startsAt.getTime()) {
      issues.push('schedule.endsAt must be after startsAt');
    }
  }
  if (!isValidTimezone(schedule.timezone)) issues.push('schedule.timezone is not a known timezone');
  const days = schedule.activeDays;
  if (
    days.some((d) => !Number.isInteger(d) || d < 1 || d > 7) ||
    new Set(days).size !== days.length
  ) {
    issues.push('schedule.activeDays must be distinct weekdays 1-7');
  }
  if (schedule.activeHours !== null) {
    const from = parseTimeOfDay(schedule.activeHours.from);
    const to = parseTimeOfDay(schedule.activeHours.to);
    if (from === null || to === null) issues.push('schedule.activeHours must be HH:MM times');
    else if (from === to) issues.push('schedule.activeHours from and to must differ');
  }
  return issues;
}

/** Inside `[startsAt, endsAt)`. */
export function isWithinWindow(schedule: CampaignSchedule, at: Date): boolean {
  const t = at.getTime();
  return t >= schedule.startsAt.getTime() && (schedule.endsAt === null || t < schedule.endsAt.getTime());
}

export interface MomentCheck {
  readonly active: boolean;
  readonly reason: Description;
}

/** Whether a purchase at `at` falls in the window, on an active day and within active hours. */
export function checkMoment(schedule: CampaignSchedule, at: Date): MomentCheck {
  if (at.getTime() < schedule.startsAt.getTime()) {
    return { active: false, reason: describe('schedule.not_started', 'The campaign had not started') };
  }
  if (schedule.endsAt !== null && at.getTime() >= schedule.endsAt.getTime()) {
    return { active: false, reason: describe('schedule.ended', 'The campaign had ended') };
  }
  if (schedule.activeDays.length > 0) {
    const weekday = localParts(at, schedule.timezone).weekday;
    if (!schedule.activeDays.includes(weekday)) {
      return {
        active: false,
        reason: describe('schedule.inactive_day', 'The campaign does not run on this day', { weekday }),
      };
    }
  }
  if (schedule.activeHours !== null) {
    const from = parseTimeOfDay(schedule.activeHours.from) ?? 0;
    const to = parseTimeOfDay(schedule.activeHours.to) ?? 0;
    const minute = localMinuteOfDay(at, schedule.timezone);
    const inside = from < to ? minute >= from && minute < to : minute >= from || minute < to;
    if (!inside) {
      return {
        active: false,
        reason: describe('schedule.inactive_hours', 'Outside the campaign hours', {
          from: schedule.activeHours.from,
          to: schedule.activeHours.to,
        }),
      };
    }
  }
  return { active: true, reason: describe('schedule.active', 'Within the campaign schedule') };
}
