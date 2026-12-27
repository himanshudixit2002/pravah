/**
 * Locales are negotiated per request (cookie, then `Accept-Language`) and never appear in URLs.
 * Adding a language: add it here, add `messages/<locale>.json` with every key, done.
 */
export const LOCALES = ['en-IN', 'hi-IN'] as const;
export type AppLocale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: AppLocale = 'en-IN';

/** Read by `src/i18n/request.ts`, written by `src/proxy.ts` and the locale switcher. */
export const LOCALE_COOKIE = 'NEXT_LOCALE';
export const LOCALE_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

/** Organizations may override it with their own setting; users with their profile preference. */
export const DEFAULT_TIME_ZONE = 'Asia/Kolkata';

export function isAppLocale(value: unknown): value is AppLocale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}
