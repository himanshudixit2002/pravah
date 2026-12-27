import { Money, type MoneyJson } from '@pravah/kernel';

/**
 * Locale-aware formatting for customer screens. Dates render in the zone given (the business's for
 * its documents, the device's otherwise); money always goes through the kernel formatter.
 */

function parse(iso: string): Date | null {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

function format(iso: string, locale: string, options: Intl.DateTimeFormatOptions): string {
  const date = parse(iso);
  if (date === null) return '';
  try {
    return new Intl.DateTimeFormat(locale, options).format(date);
  } catch {
    // An unknown zone name from a server row must not break the screen: fall back to the device.
    const { timeZone: _ignored, ...rest } = options;
    return new Intl.DateTimeFormat(locale, rest).format(date);
  }
}

/** "26 Oct 2026". */
export function formatDate(iso: string, locale: string, timeZone?: string): string {
  return format(iso, locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(timeZone === undefined ? {} : { timeZone }),
  });
}

/** "26 Oct, 4:30 pm". */
export function formatDateTime(iso: string, locale: string, timeZone?: string): string {
  return format(iso, locale, {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    ...(timeZone === undefined ? {} : { timeZone }),
  });
}

/** A `YYYY-MM-DD` calendar date (no zone shift): "26 Oct 2026". */
export function formatCalendarDate(date: string, locale: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (match === null) return date;
  const [, year = '', month = '', day = ''] = match;
  return format(`${year}-${month}-${day}T12:00:00Z`, locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** The `YYYY-MM-DD` calendar date of an instant in a zone (an invoice's date in the business's zone). */
export function calendarDateIn(iso: string, timeZone: string): string | null {
  const date = parse(iso);
  if (date === null) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const part = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((item) => item.type === type)?.value ?? '';
    return `${part('year')}-${part('month')}-${part('day')}`;
  } catch {
    return iso.slice(0, 10);
  }
}

/** A local "HH:MM" wall-clock time ("09:30") as "9:30 am" in the locale. */
export function formatTimeOfDay(time: string, locale: string): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (match === null) return time;
  const [, hours = '00', minutes = '00'] = match;
  return format(`2000-01-01T${hours}:${minutes}:00Z`, locale, {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  });
}

export function formatMoney(value: MoneyJson, locale: string): string {
  return Money.fromJSON(value).format({ locale });
}

/** "1.2 km" / "850 m"; distances come from the server's haversine in kilometres. */
export function formatDistance(km: number, units: { km: string; m: string }): string {
  if (km < 1) return `${Math.max(10, Math.round((km * 1000) / 10) * 10)} ${units.m}`;
  return `${km < 10 ? km.toFixed(1) : Math.round(km).toString()} ${units.km}`;
}

/** "4.3" for a rating average (one decimal, as the stars show). */
export function formatRating(average: number): string {
  return (Math.round(average * 10) / 10).toFixed(1);
}

/** Percent saved against the MRP, rounded down; null when there is no saving. */
export function discountPercent(price: MoneyJson, mrp: MoneyJson | null): number | null {
  if (mrp?.currency !== price.currency) return null;
  const listed = BigInt(mrp.amount);
  const selling = BigInt(price.amount);
  if (listed <= 0n || selling >= listed) return null;
  const percent = Number(((listed - selling) * 100n) / listed);
  return percent > 0 ? percent : null;
}
