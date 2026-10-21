import { CommonErrors, DEFAULT_TIMEZONE, err, ok, type Result } from '@pravah/kernel';
import { IdentityErrors } from './errors';
import { isLocale, isTheme, type Locale, type Theme } from './types';

/**
 * Per-user display preferences. Stored on `user_profiles` (typed columns for locale, timezone and
 * theme; the rest in the `preferences` jsonb) so there is exactly one row per user.
 */
export interface UserPreferences {
  readonly locale: Locale;
  /** IANA timezone used to display timestamps to this user. */
  readonly timezone: string;
  readonly theme: Theme;
  /** Honoured by both apps on top of the OS `prefers-reduced-motion` setting. */
  readonly reducedMotion: boolean;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  locale: 'en-IN',
  timezone: DEFAULT_TIMEZONE,
  theme: 'system',
  reducedMotion: false,
};

/**
 * `Intl.DateTimeFormat` throws a RangeError for unknown zones on every runtime we target (Node,
 * Deno, Hermes), which makes it the only dependency-free IANA check available to the domain.
 */
export function isValidTimezone(timezone: string): boolean {
  if (timezone.trim().length === 0 || timezone.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

export type PreferencesPatch = Partial<{
  locale: unknown;
  timezone: unknown;
  theme: unknown;
  reducedMotion: unknown;
}>;

/** Merges a partial update over the current preferences, rejecting unsupported values. */
export function applyPreferencesPatch(
  current: UserPreferences,
  patch: PreferencesPatch,
): Result<UserPreferences> {
  const locale = patch.locale ?? current.locale;
  if (!isLocale(locale)) return err(IdentityErrors.UnsupportedLocale({ locale }));
  const theme = patch.theme ?? current.theme;
  if (!isTheme(theme)) {
    return err(CommonErrors.ValidationFailed({ field: 'theme', reason: 'unknown theme' }));
  }
  const timezone = patch.timezone ?? current.timezone;
  if (typeof timezone !== 'string' || !isValidTimezone(timezone)) {
    return err(IdentityErrors.InvalidTimezone({ timezone }));
  }
  const reducedMotion = patch.reducedMotion ?? current.reducedMotion;
  if (typeof reducedMotion !== 'boolean') {
    return err(
      CommonErrors.ValidationFailed({ field: 'reducedMotion', reason: 'must be a boolean' }),
    );
  }
  return ok({ locale, timezone, theme, reducedMotion });
}
