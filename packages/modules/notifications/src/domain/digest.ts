import { type Locale } from './locale';

/** The next window boundary strictly after `now`: a notify at 10:00:00 sharp goes out at 11:00. */
export function nextDigestSlot(now: Date, windowMinutes: number): Date {
  const windowMs = Math.max(1, Math.floor(windowMinutes)) * 60_000;
  return new Date((Math.floor(now.getTime() / windowMs) + 1) * windowMs);
}

const MAX_DIGEST_LINES = 3;

/** One push summarising several held notifications for one user. */
export function buildDigest(
  items: readonly { readonly title: string }[],
  locale: Locale,
): { title: string; body: string } {
  const count = items.length;
  const shown = items.slice(0, MAX_DIGEST_LINES).map((i) => i.title);
  const extra = count - shown.length;
  if (locale === 'hi-IN') {
    const title = count === 1 ? '1 नया अपडेट' : `${count} नए अपडेट`;
    const body = extra > 0 ? `${shown.join(' · ')} और ${extra} और` : shown.join(' · ');
    return { title, body };
  }
  const title = count === 1 ? '1 new update' : `${count} new updates`;
  const body = extra > 0 ? `${shown.join(' · ')} and ${extra} more` : shown.join(' · ');
  return { title, body };
}
