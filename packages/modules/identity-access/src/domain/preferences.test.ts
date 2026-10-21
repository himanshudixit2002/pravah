import { CommonErrors } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { IdentityErrors } from './errors';
import { DEFAULT_PREFERENCES, applyPreferencesPatch, isValidTimezone } from './preferences';
import {
  LOCALES,
  PLATFORMS,
  SIGN_IN_METHODS,
  THEMES,
  isLocale,
  isPlatform,
  isSignInMethod,
  isTheme,
} from './types';

describe('isValidTimezone', () => {
  it('accepts IANA zones and rejects garbage', () => {
    expect(isValidTimezone('Asia/Kolkata')).toBe(true);
    expect(isValidTimezone('UTC')).toBe(true);
    expect(isValidTimezone('Mars/Olympus')).toBe(false);
    expect(isValidTimezone('')).toBe(false);
    expect(isValidTimezone('x'.repeat(65))).toBe(false);
  });

  it('property: random alphanumeric strings without a slash are almost never zones', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[a-z]{3,12}[0-9]{1,3}$/), (tz) => !isValidTimezone(tz)),
    );
  });
});

describe('applyPreferencesPatch', () => {
  it('merges a partial patch over the current preferences', () => {
    const result = applyPreferencesPatch(DEFAULT_PREFERENCES, { locale: 'hi-IN', theme: 'dark' });
    expect(result).toEqual({
      ok: true,
      value: { locale: 'hi-IN', timezone: 'Asia/Kolkata', theme: 'dark', reducedMotion: false },
    });
  });

  it('keeps everything when the patch is empty', () => {
    expect(applyPreferencesPatch(DEFAULT_PREFERENCES, {})).toEqual({
      ok: true,
      value: DEFAULT_PREFERENCES,
    });
  });

  it('rejects unsupported locale, theme, timezone and non-boolean reduced motion', () => {
    const locale = applyPreferencesPatch(DEFAULT_PREFERENCES, { locale: 'fr-FR' });
    expect(locale.ok).toBe(false);
    if (!locale.ok) expect(locale.error.code).toBe(IdentityErrors.UnsupportedLocale.code);
    const theme = applyPreferencesPatch(DEFAULT_PREFERENCES, { theme: 'sepia' });
    expect(theme.ok).toBe(false);
    if (!theme.ok) expect(theme.error.code).toBe(CommonErrors.ValidationFailed.code);
    const tz = applyPreferencesPatch(DEFAULT_PREFERENCES, { timezone: 'Nowhere/Land' });
    expect(tz.ok).toBe(false);
    if (!tz.ok) expect(tz.error.code).toBe(IdentityErrors.InvalidTimezone.code);
    const motion = applyPreferencesPatch(DEFAULT_PREFERENCES, { reducedMotion: 'yes' });
    expect(motion.ok).toBe(false);
    if (!motion.ok) expect(motion.error.code).toBe(CommonErrors.ValidationFailed.code);
  });
});

describe('closed vocabularies', () => {
  it('guards match their constant lists', () => {
    expect(LOCALES.every(isLocale)).toBe(true);
    expect(THEMES.every(isTheme)).toBe(true);
    expect(PLATFORMS.every(isPlatform)).toBe(true);
    expect(SIGN_IN_METHODS.every(isSignInMethod)).toBe(true);
    expect(isLocale('en-US')).toBe(false);
    expect(isTheme(1)).toBe(false);
    expect(isPlatform('windows')).toBe(false);
    expect(isSignInMethod('sms')).toBe(false);
  });
});
