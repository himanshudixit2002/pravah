import { type Id } from '@pravah/kernel';

/** Languages the product ships; adding one means adding catalogs, so the list is closed. */
export const LOCALES = ['en-IN', 'hi-IN'] as const;
export type Locale = (typeof LOCALES)[number];

export const THEMES = ['system', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

/** Where a session was opened. Matches the `platform` check constraint on `user_sessions`. */
export const PLATFORMS = ['web', 'android', 'ios'] as const;
export type Platform = (typeof PLATFORMS)[number];

/** Mirrors the `method` enum of the `UserRegistered` event. */
export const SIGN_IN_METHODS = ['password', 'magic_link', 'phone_otp', 'google'] as const;
export type SignInMethod = (typeof SIGN_IN_METHODS)[number];

export type SessionId = Id<'SessionId'>;
export type DataExportJobId = Id<'DataExportJobId'>;
/** Files are owned by the files module; this module only stores the reference. */
export type FileId = Id<'FileId'>;

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

export function isTheme(value: unknown): value is Theme {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value);
}

export function isPlatform(value: unknown): value is Platform {
  return typeof value === 'string' && (PLATFORMS as readonly string[]).includes(value);
}

export function isSignInMethod(value: unknown): value is SignInMethod {
  return typeof value === 'string' && (SIGN_IN_METHODS as readonly string[]).includes(value);
}
