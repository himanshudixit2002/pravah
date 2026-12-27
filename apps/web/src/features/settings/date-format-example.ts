/**
 * Date formats the organizations module accepts for documents (`validateLocale`), and an example
 * rendering of each so owners pick by sight ("26/10/2026") rather than by pattern.
 */
export const DOCUMENT_DATE_FORMATS = [
  'dd/MM/yyyy',
  'dd-MM-yyyy',
  'yyyy-MM-dd',
  'MM/dd/yyyy',
  'dd MMM yyyy',
] as const;

function partsIn(date: Date, timeZone: string, locale: string) {
  const numeric = new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone,
  }).formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    numeric.find((part) => part.type === type)?.value ?? '';
  const shortMonth = new Intl.DateTimeFormat(locale, { month: 'short', timeZone }).format(date);
  return { year: pick('year'), month: pick('month'), day: pick('day'), shortMonth };
}

/** `dd MMM yyyy` on 26 Oct 2026 → "26 Oct 2026"; tokens: `dd`, `MM`, `MMM`, `yyyy`. */
export function formatDateExample(
  pattern: string,
  date: Date,
  options: { readonly timeZone: string; readonly locale: string },
): string {
  const parts = partsIn(date, options.timeZone, options.locale);
  return pattern.replace(/yyyy|MMM|MM|dd/g, (token) => {
    switch (token) {
      case 'yyyy':
        return parts.year;
      case 'MMM':
        return parts.shortMonth;
      case 'MM':
        return parts.month;
      default:
        return parts.day;
    }
  });
}
