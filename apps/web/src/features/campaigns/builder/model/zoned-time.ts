/**
 * Wall-clock times in a campaign's own time zone. The builder's date-time inputs speak local
 * `YYYY-MM-DDTHH:mm` in the campaign zone (IST by default) whatever the browser's zone is; the
 * module stores instants (ISO strings with an offset).
 */
const LOCAL_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

function wallClock(instant: number, timeZone: string): Record<string, number> {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(instant));
  const out: Record<string, number> = {};
  for (const part of parts) if (part.type !== 'literal') out[part.type] = Number(part.value);
  return out;
}

/** The zone's offset from UTC at an instant, in milliseconds (IST: +19800000). */
export function zoneOffsetMs(instant: number, timeZone: string): number {
  const w = wallClock(instant, timeZone);
  const asUtc = Date.UTC(
    w.year ?? 1970,
    (w.month ?? 1) - 1,
    w.day ?? 1,
    w.hour ?? 0,
    w.minute ?? 0,
    w.second ?? 0,
  );
  return asUtc - Math.floor(instant / 1000) * 1000;
}

/** `2026-11-01T10:00` in Asia/Kolkata → `2026-11-01T04:30:00.000Z`; null for malformed input. */
export function zonedLocalToIso(local: string, timeZone: string): string | null {
  const match = LOCAL_PATTERN.exec(local);
  if (!match) return null;
  const [, y = '', mo = '', d = '', h = '', mi = ''] = match;
  const guess = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi));
  if (Number.isNaN(guess)) return null;
  // two passes settle on the right offset even across a daylight-saving change
  const first = guess - zoneOffsetMs(guess, timeZone);
  const instant = guess - zoneOffsetMs(first, timeZone);
  return new Date(instant).toISOString();
}

/** An instant as local `YYYY-MM-DDTHH:mm` in the zone (for `datetime-local` inputs). */
export function isoToZonedLocal(iso: string, timeZone: string): string {
  const instant = new Date(iso).getTime();
  if (Number.isNaN(instant)) return '';
  const w = wallClock(instant, timeZone);
  const pad = (value: number | undefined, length = 2) => String(value ?? 0).padStart(length, '0');
  return `${pad(w.year, 4)}-${pad(w.month)}-${pad(w.day)}T${pad(w.hour)}:${pad(w.minute)}`;
}

/** `true` when the runtime knows the IANA zone. */
export function isKnownTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(0);
    return true;
  } catch {
    return false;
  }
}
