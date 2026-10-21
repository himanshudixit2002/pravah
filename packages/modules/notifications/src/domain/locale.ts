/** Locales every template renders in. Hindi strings are short but real, never transliterations. */
export const SUPPORTED_LOCALES = ['en-IN', 'hi-IN'] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'en-IN';

export type Localized<T> = Readonly<Record<Locale, T>>;

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

/**
 * Maps whatever a profile stores (`hi`, `hi-IN`, `en-GB`, null) onto a supported locale. Anything
 * Hindi-ish gets Hindi; everything else gets Indian English.
 */
export function resolveLocale(raw: string | null | undefined): Locale {
  if (!raw) return DEFAULT_LOCALE;
  if (isLocale(raw)) return raw;
  return raw.toLowerCase().startsWith('hi') ? 'hi-IN' : DEFAULT_LOCALE;
}

export function pickLocalized<T>(strings: Localized<T>, locale: Locale): T {
  return strings[locale];
}
