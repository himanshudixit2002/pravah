import { err, ok, type DomainError, type Result } from '@pravah/kernel';
import { OrderErrors } from './errors';
import {
  TIME_PATTERN,
  WEEKDAYS,
  addDays,
  daysBetween,
  isIsoDate,
  localDateTime,
  minutesOf,
  timeOf,
  weekdayOf,
  type Weekday,
} from './local-time';
import { ORDER_LIMITS } from './types';

/** One opening of the delivery day: slots start at `from` and end by `to` (local time). */
export interface SlotWindow {
  readonly from: string;
  readonly to: string;
}

/**
 * How a business offers delivery (or pickup) slots. Owned by this module (`order_settings.slots`,
 * ADR-0076): the storefront's delivery options say whether and where it delivers, these say when.
 */
export interface SlotSettings {
  readonly enabled: boolean;
  /** When on, every order must name a slot; otherwise a slot is optional. */
  readonly required: boolean;
  readonly slotMinutes: number;
  /** The earliest slot starts at least this long after the order is placed. */
  readonly leadMinutes: number;
  /** Slots are offered for today and the next `daysAhead - 1` days. */
  readonly daysAhead: number;
  /** Orders per slot; `null` means unlimited. */
  readonly capacity: number | null;
  readonly weekly: Readonly<Record<Weekday, readonly SlotWindow[]>>;
}

/** A chosen slot, frozen onto the order. Dates and times are the business's local wall clock. */
export interface DeliverySlot {
  readonly date: string;
  readonly start: string;
  readonly end: string;
}

export interface OfferedSlot extends DeliverySlot {
  /** Places left; `null` when the slot has no capacity limit. */
  readonly remaining: number | null;
}

export const SLOT_MINUTES = [15, 30, 45, 60, 90, 120, 180, 240] as const;

function emptyWeek(): Record<Weekday, readonly SlotWindow[]> {
  return { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] };
}

export const DEFAULT_SLOT_SETTINGS: SlotSettings = {
  enabled: false,
  required: false,
  slotMinutes: 60,
  leadMinutes: 120,
  daysAhead: 7,
  capacity: null,
  weekly: emptyWeek(),
};

function invalid(reason: string): DomainError {
  return OrderErrors.SettingsInvalid({ field: 'slots', reason });
}

/** Checks the shape of slot settings: real times, ordered non-overlapping windows, sane limits. */
export function validateSlotSettings(settings: SlotSettings): Result<SlotSettings, DomainError> {
  if (!(SLOT_MINUTES as readonly number[]).includes(settings.slotMinutes)) {
    return err(invalid(`slot length must be one of ${SLOT_MINUTES.join(', ')} minutes`));
  }
  if (
    !Number.isInteger(settings.leadMinutes) ||
    settings.leadMinutes < 0 ||
    settings.leadMinutes > ORDER_LIMITS.maxLeadMinutes
  ) {
    return err(invalid('lead time must be 0 to 10080 minutes'));
  }
  if (
    !Number.isInteger(settings.daysAhead) ||
    settings.daysAhead < 1 ||
    settings.daysAhead > ORDER_LIMITS.maxSlotDaysAhead
  ) {
    return err(invalid('slots are offered for 1 to 30 days'));
  }
  if (
    settings.capacity !== null &&
    (!Number.isInteger(settings.capacity) ||
      settings.capacity < 1 ||
      settings.capacity > ORDER_LIMITS.maxSlotCapacity)
  ) {
    return err(invalid('capacity must be 1 to 1000 orders per slot'));
  }
  const weekly = emptyWeek();
  for (const day of WEEKDAYS) {
    const windows = [...(settings.weekly[day] ?? [])];
    if (windows.length > ORDER_LIMITS.maxSlotWindowsPerDay) {
      return err(invalid(`at most ${ORDER_LIMITS.maxSlotWindowsPerDay} windows per day`));
    }
    windows.sort((a, b) => minutesOf(a.from) - minutesOf(b.from));
    let previousEnd = -1;
    for (const window of windows) {
      if (!TIME_PATTERN.test(window.from) || !TIME_PATTERN.test(window.to)) {
        return err(invalid(`${day}: times are HH:MM`));
      }
      const from = minutesOf(window.from);
      const to = minutesOf(window.to);
      if (to - from < settings.slotMinutes) {
        return err(invalid(`${day}: ${window.from}-${window.to} is shorter than one slot`));
      }
      if (from < previousEnd) return err(invalid(`${day}: windows overlap`));
      previousEnd = to;
    }
    weekly[day] = windows;
  }
  if (settings.enabled && WEEKDAYS.every((day) => weekly[day].length === 0)) {
    return err(invalid('add at least one delivery window'));
  }
  return ok({ ...settings, required: settings.enabled && settings.required, weekly });
}

/** Slot starts of one window: `from`, `from + slot`, ... while the slot still ends by `to`. */
function startsOf(window: SlotWindow, slotMinutes: number): number[] {
  const out: number[] = [];
  const to = minutesOf(window.to);
  for (let start = minutesOf(window.from); start + slotMinutes <= to; start += slotMinutes) {
    out.push(start);
  }
  return out;
}

export function slotKey(slot: DeliverySlot): string {
  return `${slot.date} ${slot.start}`;
}

/** The earliest local wall-clock moment a slot may start at. */
function earliest(settings: SlotSettings, now: Date, timeZone: string) {
  return localDateTime(new Date(now.getTime() + settings.leadMinutes * 60_000), timeZone);
}

/**
 * Every slot offered from `now`: the business's windows over the next `daysAhead` days, starting no
 * earlier than the lead time allows. `taken` counts live orders per `slotKey` for the capacity.
 */
export function offeredSlots(
  settings: SlotSettings,
  now: Date,
  timeZone: string,
  taken: ReadonlyMap<string, number> = new Map(),
): OfferedSlot[] {
  if (!settings.enabled) return [];
  const today = localDateTime(now, timeZone).date;
  const first = earliest(settings, now, timeZone);
  const out: OfferedSlot[] = [];
  for (let offset = 0; offset < settings.daysAhead; offset += 1) {
    const date = addDays(today, offset);
    for (const window of settings.weekly[weekdayOf(date)]) {
      for (const start of startsOf(window, settings.slotMinutes)) {
        const slot = { date, start: timeOf(start), end: timeOf(start + settings.slotMinutes) };
        if (`${slot.date} ${slot.start}` < `${first.date} ${first.time}`) continue;
        const used = taken.get(slotKey(slot)) ?? 0;
        const remaining = settings.capacity === null ? null : settings.capacity - used;
        if (remaining !== null && remaining <= 0) continue;
        out.push({ ...slot, remaining });
      }
    }
  }
  return out;
}

/**
 * Whether `slot` is one the business offers at `now` (ignoring capacity, which the repository
 * enforces under a lock): a real date within the horizon, aligned to a window, after the lead time.
 */
export function checkSlot(
  settings: SlotSettings,
  slot: DeliverySlot,
  now: Date,
  timeZone: string,
): Result<DeliverySlot, DomainError> {
  const unavailable = (reason: string) => err(OrderErrors.SlotUnavailable({ ...slot, reason }));
  if (!settings.enabled) return unavailable('this business does not take slot bookings');
  if (!isIsoDate(slot.date) || !TIME_PATTERN.test(slot.start) || !TIME_PATTERN.test(slot.end)) {
    return unavailable('malformed slot');
  }
  const today = localDateTime(now, timeZone).date;
  const offset = daysBetween(today, slot.date);
  if (offset < 0 || offset >= settings.daysAhead) return unavailable('outside the booking horizon');
  const start = minutesOf(slot.start);
  if (minutesOf(slot.end) - start !== settings.slotMinutes) return unavailable('wrong slot length');
  const aligned = settings.weekly[weekdayOf(slot.date)].some((window) =>
    startsOf(window, settings.slotMinutes).includes(start),
  );
  if (!aligned) return unavailable('not one of the delivery windows');
  const first = earliest(settings, now, timeZone);
  if (`${slot.date} ${slot.start}` < `${first.date} ${first.time}`) {
    return unavailable('too soon to prepare');
  }
  return ok({ date: slot.date, start: slot.start, end: slot.end });
}
